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
    
    // Simulate network delay (1-2 seconds)
    await delay(1000 + Math.random() * 1000);
    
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
    
    // Validate inputs
    if (!amount || amount <= 0) {
        return res.status(400).json({
            success: false,
            error: 'INVALID_AMOUNT',
            message: 'Amount must be greater than 0'
        });
    }
    
    if (provider === 'sadad' && (!phone || !birthYear)) {
        return res.status(400).json({
            success: false,
            error: 'MISSING_FIELDS',
            message: 'Phone and birth year required for Sadad'
        });
    }
    
    if ((provider === 'mobicash' || provider === 'yosr') && !cardId) {
        return res.status(400).json({
            success: false,
            error: 'MISSING_FIELDS',
            message: 'Card ID required'
        });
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
    
    // Simulate network delay
    await delay(1000 + Math.random() * 1000);
    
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
    
    // Simulate network delay (1-2 seconds)
    await delay(1000 + Math.random() * 1000);
    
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

