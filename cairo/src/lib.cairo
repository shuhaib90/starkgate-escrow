#[starknet::interface]
pub trait IProductionEscrow<TContractState> {
    fn create_deal(
        ref self: TContractState,
        receiver: starknet::ContractAddress,
        token: starknet::ContractAddress,
        amount: u256,
    ) -> u64;
    fn create_escrow(
        ref self: TContractState,
        buyer: starknet::ContractAddress,
        seller: starknet::ContractAddress,
        amount: u256,
    ) -> u64;
    fn createEscrow(
        ref self: TContractState, seller: starknet::ContractAddress, amount: u256,
    ) -> u64;
    fn deposit(ref self: TContractState, escrow_id: u64);
    fn refund(ref self: TContractState, escrow_id: u64);
    fn release(ref self: TContractState, escrow_id: u64);
    fn release_funds(ref self: TContractState, escrow_id: u64);
    fn releaseFunds(ref self: TContractState, escrow_id: u64);
    fn raise_dispute(ref self: TContractState, escrow_id: u64);
    fn resolve_dispute(ref self: TContractState, escrow_id: u64, seller_wins: bool);
    fn get_deal(self: @TContractState, deal_id: u64) -> DealView;
    fn get_escrow(self: @TContractState, escrow_id: u64) -> EscrowView;
    fn get_next_deal_id(self: @TContractState) -> u64;
    fn get_next_escrow_id(self: @TContractState) -> u64;
    fn get_strk_token(self: @TContractState) -> starknet::ContractAddress;
    fn get_platform_fee_bps(self: @TContractState) -> u256;
}

#[derive(Copy, Drop, Serde, starknet::Store)]
pub struct Escrow {
    pub buyer: starknet::ContractAddress,
    pub seller: starknet::ContractAddress,
    pub amount: u256,
    pub status: u8,
    pub released_to: starknet::ContractAddress,
    pub created_at: u64,
    pub funded_at: u64,
    pub released_at: u64,
    pub disputed_at: u64,
    pub resolved_at: u64,
}

#[derive(Copy, Drop, Serde, starknet::Store)]
pub struct EscrowView {
    pub buyer: starknet::ContractAddress,
    pub seller: starknet::ContractAddress,
    pub arbiter: starknet::ContractAddress,
    pub platform: starknet::ContractAddress,
    pub strk_token: starknet::ContractAddress,
    pub amount: u256,
    pub status: u8,
    pub released_to: starknet::ContractAddress,
    pub created_at: u64,
    pub funded_at: u64,
    pub released_at: u64,
    pub disputed_at: u64,
    pub resolved_at: u64,
    pub platform_fee_bps: u256,
}

#[derive(Copy, Drop, Serde)]
pub struct DealView {
    pub payer: starknet::ContractAddress,
    pub receiver: starknet::ContractAddress,
    pub token: starknet::ContractAddress,
    pub arbiter: starknet::ContractAddress,
    pub platform: starknet::ContractAddress,
    pub amount: u256,
    pub deposited: bool,
    pub disputed: bool,
    pub completed: bool,
    pub fee_percent: u256,
}

#[starknet::interface]
trait IERC20<TContractState> {
    fn transfer(
        ref self: TContractState, recipient: starknet::ContractAddress, amount: u256,
    ) -> bool;
    fn transfer_from(
        ref self: TContractState,
        sender: starknet::ContractAddress,
        recipient: starknet::ContractAddress,
        amount: u256,
    ) -> bool;
}

#[starknet::contract]
pub mod production_escrow {
    use super::{
        DealView, Escrow, EscrowView, IERC20Dispatcher, IERC20DispatcherTrait,
        IProductionEscrow,
    };
    use core::num::traits::Zero;
    use starknet::storage::{
        StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_block_timestamp, get_caller_address};

    const STATUS_CREATED: u8 = 0_u8;
    const STATUS_FUNDED: u8 = 1_u8;
    const STATUS_RELEASED: u8 = 2_u8;
    const STATUS_DISPUTED: u8 = 3_u8;
    const BPS_DENOMINATOR: u256 = 10000_u256;

    #[storage]
    struct Storage {
        escrows: starknet::storage::Map<u64, Escrow>,
        next_escrow_id: u64,
        arbiter: ContractAddress,
        platform: ContractAddress,
        strk_token: ContractAddress,
        platform_fee_bps: u256,
        reentrancy_lock: bool,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    enum Event {
        EscrowCreated: EscrowCreated,
        FundsDeposited: FundsDeposited,
        FundsReleased: FundsReleased,
        FundsRefunded: FundsRefunded,
        DisputeRaised: DisputeRaised,
        DisputeResolved: DisputeResolved,
    }

    #[derive(Drop, starknet::Event)]
    struct EscrowCreated {
        escrow_id: u64,
        buyer: ContractAddress,
        seller: ContractAddress,
        amount: u256,
        created_at: u64,
    }

    #[derive(Drop, starknet::Event)]
    struct FundsDeposited {
        escrow_id: u64,
        buyer: ContractAddress,
        amount: u256,
        funded_at: u64,
    }

    #[derive(Drop, starknet::Event)]
    struct FundsReleased {
        escrow_id: u64,
        recipient: ContractAddress,
        released_by: ContractAddress,
        payout_amount: u256,
        platform_fee: u256,
        released_at: u64,
    }

    #[derive(Drop, starknet::Event)]
    struct FundsRefunded {
        escrow_id: u64,
        refunded_by: ContractAddress,
        buyer: ContractAddress,
        amount: u256,
        refunded_at: u64,
    }

    #[derive(Drop, starknet::Event)]
    struct DisputeRaised {
        escrow_id: u64,
        raised_by: ContractAddress,
        disputed_at: u64,
    }

    #[derive(Drop, starknet::Event)]
    struct DisputeResolved {
        escrow_id: u64,
        resolved_by: ContractAddress,
        winner: ContractAddress,
        payout_amount: u256,
        platform_fee: u256,
        resolved_at: u64,
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        arbiter: ContractAddress,
        platform: ContractAddress,
        strk_token: ContractAddress,
        platform_fee_bps: u256,
    ) {
        assert(!arbiter.is_zero(), 'invalid arbiter');
        assert(!platform.is_zero(), 'invalid platform');
        assert(!strk_token.is_zero(), 'invalid token');
        assert(platform_fee_bps <= BPS_DENOMINATOR, 'fee too high');

        self.arbiter.write(arbiter);
        self.platform.write(platform);
        self.strk_token.write(strk_token);
        self.platform_fee_bps.write(platform_fee_bps);
        self.next_escrow_id.write(1);
        self.reentrancy_lock.write(false);
    }

    #[abi(embed_v0)]
    impl ProductionEscrow of IProductionEscrow<ContractState> {
        fn create_deal(
            ref self: ContractState,
            receiver: ContractAddress,
            token: ContractAddress,
            amount: u256,
        ) -> u64 {
            let caller = get_caller_address();
            assert(token == self.strk_token.read(), 'unsupported token');
            self.create_escrow_record(caller, receiver, amount)
        }

        fn create_escrow(
            ref self: ContractState,
            buyer: ContractAddress,
            seller: ContractAddress,
            amount: u256,
        ) -> u64 {
            let caller = get_caller_address();
            assert(caller == buyer, 'caller not buyer');
            self.create_escrow_record(buyer, seller, amount)
        }

        fn createEscrow(
            ref self: ContractState, seller: ContractAddress, amount: u256,
        ) -> u64 {
            let buyer = get_caller_address();
            self.create_escrow_record(buyer, seller, amount)
        }

        fn deposit(ref self: ContractState, escrow_id: u64) {
            let caller = get_caller_address();
            let now = get_block_timestamp();
            let mut escrow = self.load_escrow(escrow_id);

            assert(caller == escrow.buyer, 'only buyer');
            assert(escrow.status == STATUS_CREATED, 'invalid status');

            self.enter_non_reentrant();
            let token = IERC20Dispatcher { contract_address: self.strk_token.read() };
            let transferred = token.transfer_from(
                caller, starknet::get_contract_address(), escrow.amount,
            );
            self.exit_non_reentrant();
            assert(transferred, 'deposit failed');

            escrow.status = STATUS_FUNDED;
            escrow.funded_at = now;
            self.escrows.write(escrow_id, escrow);

            self.emit(FundsDeposited {
                escrow_id,
                buyer: caller,
                amount: escrow.amount,
                funded_at: now,
            });
        }

        fn refund(ref self: ContractState, escrow_id: u64) {
            let caller = get_caller_address();
            let now = get_block_timestamp();
            let mut escrow = self.load_escrow(escrow_id);

            assert(caller == escrow.buyer, 'only buyer');
            assert(escrow.status == STATUS_FUNDED, 'invalid status');

            self.enter_non_reentrant();
            let token = IERC20Dispatcher { contract_address: self.strk_token.read() };
            let refunded = token.transfer(escrow.buyer, escrow.amount);
            self.exit_non_reentrant();
            assert(refunded, 'refund failed');

            escrow.status = STATUS_RELEASED;
            escrow.released_to = escrow.buyer;
            escrow.released_at = now;
            escrow.resolved_at = now;
            self.escrows.write(escrow_id, escrow);

            self.emit(FundsRefunded {
                escrow_id,
                refunded_by: caller,
                buyer: escrow.buyer,
                amount: escrow.amount,
                refunded_at: now,
            });
        }

        fn release(ref self: ContractState, escrow_id: u64) {
            self.release_funds(escrow_id);
        }

        fn release_funds(ref self: ContractState, escrow_id: u64) {
            let caller = get_caller_address();
            let mut escrow = self.load_escrow(escrow_id);

            if caller == escrow.buyer {
                assert(escrow.status == STATUS_FUNDED, 'buyer cannot release');
                let (payout, fee, now) = self.release_to_seller(escrow, caller);
                escrow.status = STATUS_RELEASED;
                escrow.released_to = escrow.seller;
                escrow.released_at = now;
                self.escrows.write(escrow_id, escrow);

                self.emit(FundsReleased {
                    escrow_id,
                    recipient: escrow.seller,
                    released_by: caller,
                    payout_amount: payout,
                    platform_fee: fee,
                    released_at: now,
                });
                return;
            }

            assert(caller == self.arbiter.read(), 'forbidden');
            assert(escrow.status == STATUS_DISPUTED, 'arbiter requires dispute');

            let (payout, fee, now) = self.release_to_seller(escrow, caller);
            escrow.status = STATUS_RELEASED;
            escrow.released_to = escrow.seller;
            escrow.released_at = now;
            escrow.resolved_at = now;
            self.escrows.write(escrow_id, escrow);

            self.emit(FundsReleased {
                escrow_id,
                recipient: escrow.seller,
                released_by: caller,
                payout_amount: payout,
                platform_fee: fee,
                released_at: now,
            });
            self.emit(DisputeResolved {
                escrow_id,
                resolved_by: caller,
                winner: escrow.seller,
                payout_amount: payout,
                platform_fee: fee,
                resolved_at: now,
            });
        }

        fn releaseFunds(ref self: ContractState, escrow_id: u64) {
            self.release_funds(escrow_id);
        }

        fn raise_dispute(ref self: ContractState, escrow_id: u64) {
            let caller = get_caller_address();
            let now = get_block_timestamp();
            let mut escrow = self.load_escrow(escrow_id);

            assert(caller == escrow.buyer || caller == escrow.seller, 'forbidden');
            assert(escrow.status == STATUS_FUNDED, 'cannot dispute');

            escrow.status = STATUS_DISPUTED;
            escrow.disputed_at = now;
            self.escrows.write(escrow_id, escrow);

            self.emit(DisputeRaised {
                escrow_id,
                raised_by: caller,
                disputed_at: now,
            });
        }

        fn resolve_dispute(ref self: ContractState, escrow_id: u64, seller_wins: bool) {
            let caller = get_caller_address();
            let mut escrow = self.load_escrow(escrow_id);

            assert(caller == self.arbiter.read(), 'only arbiter');
            assert(escrow.status == STATUS_DISPUTED, 'no dispute');

            let now = get_block_timestamp();

            if seller_wins {
                let (payout, fee, release_time) = self.release_to_seller(escrow, caller);
                escrow.status = STATUS_RELEASED;
                escrow.released_to = escrow.seller;
                escrow.released_at = release_time;
                escrow.resolved_at = release_time;
                self.escrows.write(escrow_id, escrow);

                self.emit(FundsReleased {
                    escrow_id,
                    recipient: escrow.seller,
                    released_by: caller,
                    payout_amount: payout,
                    platform_fee: fee,
                    released_at: release_time,
                });
                self.emit(DisputeResolved {
                    escrow_id,
                    resolved_by: caller,
                    winner: escrow.seller,
                    payout_amount: payout,
                    platform_fee: fee,
                    resolved_at: release_time,
                });
                return;
            }

            self.enter_non_reentrant();
            let token = IERC20Dispatcher { contract_address: self.strk_token.read() };
            let refunded = token.transfer(escrow.buyer, escrow.amount);
            self.exit_non_reentrant();
            assert(refunded, 'refund failed');

            escrow.status = STATUS_RELEASED;
            escrow.released_to = escrow.buyer;
            escrow.released_at = now;
            escrow.resolved_at = now;
            self.escrows.write(escrow_id, escrow);

            self.emit(DisputeResolved {
                escrow_id,
                resolved_by: caller,
                winner: escrow.buyer,
                payout_amount: escrow.amount,
                platform_fee: 0_u256,
                resolved_at: now,
            });
        }

        fn get_deal(self: @ContractState, deal_id: u64) -> DealView {
            let escrow = self.load_escrow(deal_id);
            let fee_percent = self.platform_fee_bps.read() / 100_u256;
            DealView {
                payer: escrow.buyer,
                receiver: escrow.seller,
                token: self.strk_token.read(),
                arbiter: self.arbiter.read(),
                platform: self.platform.read(),
                amount: escrow.amount,
                deposited: escrow.status != STATUS_CREATED,
                disputed: escrow.status == STATUS_DISPUTED,
                completed: escrow.status == STATUS_RELEASED,
                fee_percent,
            }
        }

        fn get_escrow(self: @ContractState, escrow_id: u64) -> EscrowView {
            let escrow = self.load_escrow(escrow_id);
            EscrowView {
                buyer: escrow.buyer,
                seller: escrow.seller,
                arbiter: self.arbiter.read(),
                platform: self.platform.read(),
                strk_token: self.strk_token.read(),
                amount: escrow.amount,
                status: escrow.status,
                released_to: escrow.released_to,
                created_at: escrow.created_at,
                funded_at: escrow.funded_at,
                released_at: escrow.released_at,
                disputed_at: escrow.disputed_at,
                resolved_at: escrow.resolved_at,
                platform_fee_bps: self.platform_fee_bps.read(),
            }
        }

        fn get_next_escrow_id(self: @ContractState) -> u64 {
            self.next_escrow_id.read()
        }

        fn get_next_deal_id(self: @ContractState) -> u64 {
            self.next_escrow_id.read()
        }

        fn get_strk_token(self: @ContractState) -> ContractAddress {
            self.strk_token.read()
        }

        fn get_platform_fee_bps(self: @ContractState) -> u256 {
            self.platform_fee_bps.read()
        }
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn create_escrow_record(
            ref self: ContractState,
            buyer: ContractAddress,
            seller: ContractAddress,
            amount: u256,
        ) -> u64 {
            let now = get_block_timestamp();
            assert(!buyer.is_zero(), 'invalid buyer');
            assert(!seller.is_zero(), 'invalid seller');
            assert(buyer != seller, 'same party');
            assert(amount > 0_u256, 'amount zero');

            let escrow_id = self.next_escrow_id.read();
            self.next_escrow_id.write(escrow_id + 1);

            self.escrows.write(
                escrow_id,
                Escrow {
                    buyer,
                    seller,
                    amount,
                    status: STATUS_CREATED,
                    released_to: starknet::contract_address_const::<0>(),
                    created_at: now,
                    funded_at: 0,
                    released_at: 0,
                    disputed_at: 0,
                    resolved_at: 0,
                },
            );

            self.emit(EscrowCreated { escrow_id, buyer, seller, amount, created_at: now });
            escrow_id
        }

        fn load_escrow(self: @ContractState, escrow_id: u64) -> Escrow {
            let escrow = self.escrows.read(escrow_id);
            assert(!escrow.buyer.is_zero(), 'missing escrow');
            escrow
        }

        fn enter_non_reentrant(ref self: ContractState) {
            assert(!self.reentrancy_lock.read(), 'reentrancy');
            self.reentrancy_lock.write(true);
        }

        fn exit_non_reentrant(ref self: ContractState) {
            self.reentrancy_lock.write(false);
        }

        fn release_to_seller(
            ref self: ContractState, escrow: Escrow, released_by: ContractAddress,
        ) -> (u256, u256, u64) {
            let fee = (escrow.amount * self.platform_fee_bps.read()) / BPS_DENOMINATOR;
            let seller_amount = escrow.amount - fee;
            let now = get_block_timestamp();

            self.enter_non_reentrant();
            let token = IERC20Dispatcher { contract_address: self.strk_token.read() };
            let paid_seller = token.transfer(escrow.seller, seller_amount);
            assert(paid_seller, 'seller transfer failed');

            if fee > 0_u256 {
                let paid_platform = token.transfer(self.platform.read(), fee);
                assert(paid_platform, 'fee transfer failed');
            }
            self.exit_non_reentrant();

            (seller_amount, fee, now)
        }
    }
}
