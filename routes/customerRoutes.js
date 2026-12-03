/**
 * @file customerRoutes.js
 * @description Routes clients et encaissement des dettes.
 * @module Routes/Customer
 */

const router = require('express').Router();

const ctrl = require('../controllers/customerController');

const {
    protect,
    requireRole
} = require('../middleware/authMiddleware');

const {
    checkDebtCollection
} = require('../middleware/cashSessionGuard');

// =====================================================
// 1. AUTHENTIFICATION ET ACCES ENTREPRISE
// =====================================================

router.use(protect);

router.use(
    requireRole('ADMIN', 'MANAGER', 'CASHIER')
);

// =====================================================
// 2. CONSULTATION DES CLIENTS
// =====================================================

router.get('/', ctrl.getAll);

router.get('/debts', ctrl.getDebts);

router.get('/debt-history', ctrl.getDebtHistory);

router.get('/debt-evolution', ctrl.getDebtEvolution);

router.get('/search', ctrl.search);

router.get(
    '/company/:companyId',
    ctrl.getByCompany
);

// =====================================================
// 3. ENCAISSEMENT DES DETTES
// =====================================================

router.post(
    '/:customerId/pay-dette',

    requireRole('ADMIN', 'MANAGER', 'CASHIER'),

    checkDebtCollection,

    ctrl.payDette
);

// =====================================================
// 4. DETAILS D'UN CLIENT
// =====================================================

router.get(
    '/:customerId',
    ctrl.getOne
);

// =====================================================
// 5. CREATION
// =====================================================

router.post(
    '/',
    requireRole('ADMIN', 'MANAGER', 'CASHIER'),
    ctrl.create
);

// =====================================================
// 6. MODIFICATION
// =====================================================

router.put(
    '/:customerId',
    requireRole('ADMIN', 'MANAGER'),
    ctrl.update
);

// =====================================================
// 7. DESACTIVATION LOGIQUE
// =====================================================

router.delete(
    '/:customerId',
    requireRole('ADMIN'),
    ctrl.remove
);

module.exports = router;