//
//  Mock Payment Server
//  Simulates real payment provider APIs for testing
//

const express = require('express');
const cors = require('cors');
const app = express();
const PORT = process.env.PORT || 3000; // Railway provides PORT environment variable

app.use(cors());
app.use(express.json());

// In-memory storage (in production, use database)
const pendingTransactions = new Map();
const completedTransactions = new Map();
const analytics = {
    topUps: [],
    orders: [],
    errors: []
};

// ============================================
// Mock User Database (for testing validation)
// ============================================

// Mock registered users (simulating provider's database)
const registeredUsers = {
    // Sadad users (phone + birth year) - Phone must be 10 digits starting with 0
    sadad: new Map([
        ['0912345678', { birthYear: '1990', balance: 500.0, status: 'active' }],
        ['0923456789', { birthYear: '1985', balance: 1000.0, status: 'active' }],
        ['0934567890', { birthYear: '1995', balance: 50.0, status: 'active' }], // Low balance for testing
        ['0945678901', { birthYear: '2000', balance: 200.0, status: 'blocked' }], // Blocked account
        ['0956789012', { birthYear: '2010', balance: 300.0, status: 'active' }], // Underage (for testing)
    ]),
    // Mobi Cash users (card ID)
    mobicash: new Map([
        ['123456789', { balance: 500.0, status: 'active' }],
        ['234567890', { balance: 1000.0, status: 'active' }],
        ['345678901', { balance: 30.0, status: 'active' }], // Low balance
        ['456789012', { balance: 200.0, status: 'blocked' }], // Blocked card
    ]),
    // Yosr users (card ID)
    yosr: new Map([
        ['987654321', { balance: 500.0, status: 'active' }],
        ['876543210', { balance: 1000.0, status: 'active' }],
        ['765432109', { balance: 25.0, status: 'active' }], // Low balance
        ['654321098', { balance: 200.0, status: 'blocked' }], // Blocked card
    ])
};

// Simulate network delays
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Simulate random failures (5% failure rate for testing)
const shouldFail = () => Math.random() < 0.05;

// Generate OTP (6 digits)
const generateOTP = () => Math.floor(100000 + Math.random() * 900000).toString();

// ============================================
// Payment Provider Endpoints
// ============================================

// 1. Initiate Top-Up
app.post('/api/payment/:provider/initiate', async (req, res) => {
    const { provider } = req.params;
    const { phone, birthYear, cardId, amount } = req.body;
    
    console.log(`\n🔵 [${provider.toUpperCase()}] Initiate request received:`);
    console.log(`   Phone: ${phone || 'N/A'}`);
    console.log(`   Birth Year: ${birthYear || 'N/A'}`);
    console.log(`   Card ID: ${cardId || 'N/A'}`);
    console.log(`   Amount: ${amount} LYD`);
    
    // Simulate minimal network delay (100-300ms for fast UX)
    await delay(100 + Math.random() * 200);
    
    // Simulate random failures
    if (shouldFail()) {
        analytics.errors.push({
            provider,
            type: 'initiate_failure',
            timestamp: new Date().toISOString()
        });
        return res.status(500).json({
            success: false,
            error: 'NETWORK_ERROR',
            message: 'Payment service temporarily unavailable'
        });
    }
    
    // ============================================
    // VALIDATION: Format & Existence Checks
    // ============================================
    
    // 1. Amount validation
    if (!amount || amount <= 0) {
        return res.status(400).json({
            success: false,
            error: 'INVALID_AMOUNT',
            message: 'Amount must be greater than 0'
        });
    }
    
    // 2. Provider-specific validation
    if (provider === 'sadad') {
        // Check required fields
        if (!phone || !birthYear) {
            return res.status(400).json({
                success: false,
                error: 'MISSING_FIELDS',
                message: 'Phone and birth year required for Sadad'
            });
        }
        
        // Format validation: Phone must be 10 digits starting with 0
        const phoneRegex = /^0[0-9]{9}$/;
        if (!phoneRegex.test(phone)) {
            return res.status(400).json({
                success: false,
                error: 'INVALID_PHONE_FORMAT',
                message: 'Phone number must be 10 digits starting with 0 (e.g., 0912345678)',
                code: 'PHONE_FORMAT_ERROR'
            });
        }
        
        // Format validation: Birth year must be 4 digits
        const yearRegex = /^[0-9]{4}$/;
        if (!yearRegex.test(birthYear)) {
            return res.status(400).json({
                success: false,
                error: 'INVALID_BIRTH_YEAR_FORMAT',
                message: 'Birth year must be 4 digits',
                code: 'BIRTH_YEAR_FORMAT_ERROR'
            });
        }
        
        // Range validation: Birth year must be reasonable
        const year = parseInt(birthYear);
        const currentYear = new Date().getFullYear();
        if (year < 1950 || year > currentYear - 10) {
            return res.status(400).json({
                success: false,
                error: 'INVALID_BIRTH_YEAR_RANGE',
                message: `Birth year must be between 1950 and ${currentYear - 10}`,
                code: 'BIRTH_YEAR_RANGE_ERROR'
            });
        }
        
        // Existence check: Phone must be registered
        const user = registeredUsers.sadad.get(phone);
        if (!user) {
            return res.status(400).json({
                success: false,
                error: 'PHONE_NOT_FOUND',
                message: 'Phone number not registered with Sadad',
                code: 'PHONE_NOT_REGISTERED'
            });
        }
        
        // Account status check: Account must be active
        if (user.status !== 'active') {
            return res.status(400).json({
                success: false,
                error: 'ACCOUNT_BLOCKED',
                message: 'Account is blocked. Please contact support.',
                code: 'ACCOUNT_BLOCKED'
            });
        }
        
        // Identity verification: Birth year must match
        if (user.birthYear !== birthYear) {
            return res.status(400).json({
                success: false,
                error: 'BIRTH_YEAR_MISMATCH',
                message: 'Birth year does not match registered information',
                code: 'IDENTITY_VERIFICATION_FAILED'
            });
        }
        
        // Age verification: User must be 18+ years old
        const age = currentYear - year;
        if (age < 18) {
            return res.status(400).json({
                success: false,
                error: 'UNDERAGE',
                message: 'User must be 18+ years old',
                code: 'UNDERAGE_USER',
                age: age
            });
        }
        
        // Balance check: Account must have sufficient funds
        if (user.balance < amount) {
            return res.status(400).json({
                success: false,
                error: 'INSUFFICIENT_FUNDS',
                message: 'Account balance insufficient',
                code: 'INSUFFICIENT_FUNDS',
                currentBalance: user.balance,
                requiredAmount: amount,
                shortfall: amount - user.balance
            });
        }
        
    } else if (provider === 'mobicash' || provider === 'yosr') {
        // Check required fields
        if (!cardId) {
            return res.status(400).json({
                success: false,
                error: 'MISSING_FIELDS',
                message: 'Card ID is required'
            });
        }
        
        // Format validation: Card ID must be 9-10 digits
        const cardIdRegex = /^[0-9]{9,10}$/;
        if (!cardIdRegex.test(cardId)) {
            return res.status(400).json({
                success: false,
                error: 'INVALID_CARD_ID_FORMAT',
                message: 'Card ID must be 9-10 digits',
                code: 'CARD_ID_FORMAT_ERROR'
            });
        }
        
        // Existence check: Card must be registered
        const user = registeredUsers[provider].get(cardId);
        if (!user) {
            return res.status(400).json({
                success: false,
                error: 'CARD_NOT_FOUND',
                message: `Card ID not found or not registered with ${provider}`,
                code: 'CARD_NOT_REGISTERED'
            });
        }
        
        // Account status check: Card must be active
        if (user.status !== 'active') {
            return res.status(400).json({
                success: false,
                error: 'CARD_BLOCKED',
                message: 'Card is blocked. Please contact support.',
                code: 'CARD_BLOCKED'
            });
        }
        
        // Balance check: Account must have sufficient funds
        if (user.balance < amount) {
            return res.status(400).json({
                success: false,
                error: 'INSUFFICIENT_FUNDS',
                message: 'Account balance insufficient',
                code: 'INSUFFICIENT_FUNDS',
                currentBalance: user.balance,
                requiredAmount: amount,
                shortfall: amount - user.balance
            });
        }
    }
    
    // Generate transaction ID
    const transactionId = `${provider.toUpperCase()}-${Date.now()}-${Math.random().toString(36).substr(2, 8)}`;
    const otp = generateOTP();
    
    // Store pending transaction
    pendingTransactions.set(transactionId, {
        provider,
        phone,
        birthYear,
        cardId,
        amount,
        otp,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000) // 5 minutes expiry
    });
    
    // Log analytics
    analytics.topUps.push({
        transactionId,
        provider,
        amount,
        status: 'initiated',
        timestamp: new Date().toISOString()
    });
    
    console.log(`📱 [${provider}] Initiated top-up: ${amount} LYD`);
    console.log(`🔐 [${provider}] OTP generated: ${otp} (expires in 5 minutes)`);
    console.log(`📋 Transaction ID: ${transactionId}\n`);
    
    res.json({
        success: true,
        transactionId,
        amount,
        expiresIn: 300 // 5 minutes in seconds
    });
});

// 2. Confirm Top-Up with OTP
app.post('/api/payment/:provider/confirm', async (req, res) => {
    const { provider } = req.params;
    const { transactionId, otp } = req.body;
    
    console.log(`\n🟢 [${provider.toUpperCase()}] Confirm request received:`);
    console.log(`   Transaction ID: ${transactionId}`);
    console.log(`   OTP: ${otp}`);
    
    // Simulate minimal network delay (100-300ms for fast UX)
    await delay(100 + Math.random() * 200);
    
    // Simulate random failures
    if (shouldFail()) {
        analytics.errors.push({
            provider,
            transactionId,
            type: 'confirm_failure',
            timestamp: new Date().toISOString()
        });
        return res.status(500).json({
            success: false,
            error: 'NETWORK_ERROR',
            message: 'Payment service temporarily unavailable'
        });
    }
    
    // Find transaction
    const transaction = pendingTransactions.get(transactionId);
    
    if (!transaction) {
        return res.status(404).json({
            success: false,
            error: 'TRANSACTION_NOT_FOUND',
            message: 'Transaction not found or expired'
        });
    }
    
    // Check expiry
    if (new Date() > transaction.expiresAt) {
        pendingTransactions.delete(transactionId);
        return res.status(400).json({
            success: false,
            error: 'TRANSACTION_EXPIRED',
            message: 'Transaction has expired. Please initiate a new transaction.'
        });
    }
    
    // Verify OTP
    if (otp !== transaction.otp) {
        analytics.errors.push({
            provider,
            transactionId,
            type: 'invalid_otp',
            timestamp: new Date().toISOString()
        });
        return res.status(400).json({
            success: false,
            error: 'INVALID_OTP',
            message: 'Invalid OTP code',
            attemptsRemaining: 2 // Mock remaining attempts
        });
    }
    
    // Deduct balance from user account (simulating real provider)
    if (transaction.provider === 'sadad' && transaction.phone) {
        const user = registeredUsers.sadad.get(transaction.phone);
        if (user) {
            const previousBalance = user.balance;
            user.balance -= transaction.amount;
            console.log(`  💰 Balance deducted: ${previousBalance} → ${user.balance} LYD`);
        }
    } else if ((transaction.provider === 'mobicash' || transaction.provider === 'yosr') && transaction.cardId) {
        const user = registeredUsers[transaction.provider].get(transaction.cardId);
        if (user) {
            const previousBalance = user.balance;
            user.balance -= transaction.amount;
            console.log(`  💰 Balance deducted: ${previousBalance} → ${user.balance} LYD`);
        }
    }
    
    // Move to completed
    pendingTransactions.delete(transactionId);
    completedTransactions.set(transactionId, {
        ...transaction,
        confirmedAt: new Date(),
        status: 'confirmed'
    });
    
    // Update analytics
    const topUpIndex = analytics.topUps.findIndex(t => t.transactionId === transactionId);
    if (topUpIndex !== -1) {
        analytics.topUps[topUpIndex].status = 'confirmed';
        analytics.topUps[topUpIndex].confirmedAt = new Date().toISOString();
    }
    
    console.log(`✅ [${provider}] Top-up confirmed: ${transaction.amount} LYD`);
    console.log(`🧾 Receipt ID: RCP-${Date.now()}-${Math.random().toString(36).substr(2, 8)}\n`);
    
    // Generate receipt
    const receipt = {
        receiptId: `RCP-${Date.now()}-${Math.random().toString(36).substr(2, 8)}`,
        transactionId,
        provider,
        amount: transaction.amount,
        currency: 'LYD',
        status: 'confirmed',
        timestamp: new Date().toISOString()
    };
    
    res.json({
        success: true,
        receipt,
        amount: transaction.amount
    });
});

// 3. Webhook Endpoint (for payment confirmations)
app.post('/api/webhook/payment', async (req, res) => {
    const { transactionId, status, provider } = req.body;
    
    console.log(`🔔 Webhook received: ${transactionId} - ${status}`);
    
    // In production, verify webhook signature here
    
    // Update transaction status
    if (completedTransactions.has(transactionId)) {
        const transaction = completedTransactions.get(transactionId);
        transaction.webhookReceived = true;
        transaction.webhookStatus = status;
    }
    
    res.json({ success: true, received: true });
});

// 4. Transaction Status
app.get('/api/payment/transaction/:transactionId', async (req, res) => {
    const { transactionId } = req.params;
    
    const pending = pendingTransactions.get(transactionId);
    const completed = completedTransactions.get(transactionId);
    
    if (completed) {
        return res.json({
            success: true,
            status: 'confirmed',
            transaction: completed
        });
    }
    
    if (pending) {
        return res.json({
            success: true,
            status: 'pending',
            transaction: {
                transactionId,
                provider: pending.provider,
                amount: pending.amount,
                expiresAt: pending.expiresAt
            }
        });
    }
    
    res.status(404).json({
        success: false,
        error: 'TRANSACTION_NOT_FOUND'
    });
});

// 5. Analytics Endpoint
app.get('/api/analytics', (req, res) => {
    res.json({
        topUps: analytics.topUps.length,
        orders: analytics.orders.length,
        errors: analytics.errors.length,
        totalRevenue: analytics.topUps
            .filter(t => t.status === 'confirmed')
            .reduce((sum, t) => sum + t.amount, 0),
        details: analytics
    });
});

// 6. Settlement - Transfer Money to App Owner Account
app.post('/api/payment/settle', async (req, res) => {
    const { orderId, amount, provider } = req.body;
    
    console.log(`\n💰 [SETTLEMENT] Settlement request received:`);
    console.log(`   Order ID: ${orderId}`);
    console.log(`   Amount: ${amount} LYD`);
    console.log(`   Provider: ${provider}`);
    
    // Simulate minimal network delay (100-300ms for fast UX)
    await delay(100 + Math.random() * 200);
    
    // Simulate random failures (5% failure rate)
    if (shouldFail()) {
        analytics.errors.push({
            type: 'settlement_failure',
            orderId,
            amount,
            provider,
            timestamp: new Date().toISOString()
        });
        return res.status(500).json({
            success: false,
            error: 'SETTLEMENT_ERROR',
            message: 'Settlement service temporarily unavailable'
        });
    }
    
    // Validate inputs
    if (!orderId || !amount || amount <= 0 || !provider) {
        return res.status(400).json({
            success: false,
            error: 'INVALID_REQUEST',
            message: 'Order ID, amount, and provider are required'
        });
    }
    
    // Generate settlement ID
    const settlementId = `SETTLE-${Date.now()}-${Math.random().toString(36).substr(2, 8)}`;
    
    // Simulate money transfer from app wallet to app owner's account
    // In production, this would:
    // 1. Deduct from app wallet balance
    // 2. Transfer to app owner's bank account via payment provider
    // 3. Get confirmation from bank
    // 4. Return settlement ID
    
    const settlement = {
        settlementId,
        orderId,
        amount,
        provider,
        status: 'completed',
        transferredAt: new Date().toISOString(),
        // Mock app owner account details (in production, get from config)
        appOwnerAccount: {
            accountNumber: 'MOCK_ACCOUNT_123456', // Replace with real account
            bankName: 'Mock Bank', // Replace with real bank
            provider: provider
        }
    };
    
    // Store settlement record
    completedTransactions.set(settlementId, {
        ...settlement,
        type: 'settlement'
    });
    
    // Log analytics
    analytics.orders.push({
        orderId,
        settlementId,
        amount,
        provider,
        status: 'settled',
        timestamp: new Date().toISOString()
    });
    
    console.log(`✅ [SETTLEMENT] Money transferred to app owner account:`);
    console.log(`   Settlement ID: ${settlementId}`);
    console.log(`   Order ID: ${orderId}`);
    console.log(`   Amount: ${amount} LYD`);
    console.log(`   Provider: ${provider}`);
    console.log(`   App Owner Account: ${settlement.appOwnerAccount.accountNumber}`);
    console.log(`   Status: COMPLETED ✅\n`);
    
    res.json({
        success: true,
        settlementId,
        amount,
        status: 'completed',
        transferredAt: settlement.transferredAt
    });
});

// 7. Health Check
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        pendingTransactions: pendingTransactions.size,
        completedTransactions: completedTransactions.size
    });
});

// 8. Get OTP for Testing (TESTING ONLY - Remove in production)
app.get('/api/test/otp/:transactionId', (req, res) => {
    const { transactionId } = req.params;
    const transaction = pendingTransactions.get(transactionId);
    
    if (!transaction) {
        return res.status(404).json({
            success: false,
            error: 'TRANSACTION_NOT_FOUND'
        });
    }
    
    // Only return OTP if transaction hasn't expired
    if (new Date() > transaction.expiresAt) {
        return res.status(400).json({
            success: false,
            error: 'TRANSACTION_EXPIRED'
        });
    }
    
    res.json({
        success: true,
        otp: transaction.otp,
        expiresAt: transaction.expiresAt
    });
});

// 9. Get Settlement Status
app.get('/api/payment/settlement/:settlementId', (req, res) => {
    const { settlementId } = req.params;
    const settlement = completedTransactions.get(settlementId);
    
    if (!settlement || settlement.type !== 'settlement') {
        return res.status(404).json({
            success: false,
            error: 'SETTLEMENT_NOT_FOUND',
            message: 'Settlement not found'
        });
    }
    
    res.json({
        success: true,
        settlement: {
            settlementId: settlement.settlementId,
            orderId: settlement.orderId,
            amount: settlement.amount,
            provider: settlement.provider,
            status: settlement.status,
            transferredAt: settlement.transferredAt
        }
    });
});

// 10. Get All Settlements (for admin/testing)
app.get('/api/payment/settlements', (req, res) => {
    const settlements = Array.from(completedTransactions.values())
        .filter(t => t.type === 'settlement')
        .map(t => ({
            settlementId: t.settlementId,
            orderId: t.orderId,
            amount: t.amount,
            provider: t.provider,
            status: t.status,
            transferredAt: t.transferredAt
        }));
    
    res.json({
        success: true,
        count: settlements.length,
        settlements
    });
});

// 11. Reset Server (for testing)
app.post('/api/reset', (req, res) => {
    pendingTransactions.clear();
    completedTransactions.clear();
    analytics.topUps = [];
    analytics.orders = [];
    analytics.errors = [];
    res.json({ success: true, message: 'Server reset' });
});

// Start server
app.listen(PORT, () => {
    console.log(`🚀 Mock Payment Server running on http://localhost:${PORT}`);
    console.log(`📝 Endpoints:`);
    console.log(`   POST /api/payment/:provider/initiate     - Initiate wallet top-up`);
    console.log(`   POST /api/payment/:provider/confirm      - Confirm wallet top-up`);
    console.log(`   POST /api/payment/settle                 - Transfer to app owner (SETTLEMENT)`);
    console.log(`   GET  /api/payment/transaction/:id       - Get transaction status`);
    console.log(`   GET  /api/payment/settlement/:id        - Get settlement status`);
    console.log(`   GET  /api/payment/settlements            - Get all settlements`);
    console.log(`   POST /api/webhook/payment                - Webhook endpoint`);
    console.log(`   GET  /api/analytics                     - Analytics dashboard`);
    console.log(`   GET  /health                            - Health check`);
    console.log(`   GET  /api/test/otp/:transactionId       - Get OTP (testing only)`);
    console.log(`   POST /api/reset                         - Reset server (testing)`);
    console.log(`\n💰 Complete Payment Flow:`);
    console.log(`   1. Top-Up: User's Bank → App Wallet`);
    console.log(`   2. Settlement: App Wallet → App Owner Account`);
    console.log(`\n✅ Mock payment environment ready!\n`);
});

