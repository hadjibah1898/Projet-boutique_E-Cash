/**
 * @file userRoutes.js
 * @description Routes utilisateurs.
 * @module Routes/User
 */

const router = require('express').Router();

const ctrl = require('../controllers/userController');

const {
  protect,
  requireRole
} = require('../middleware/authMiddleware');

// Toutes les routes nécessitent une authentification.
router.use(protect);

// Création d'un caissier par un ADMIN ou un MANAGER.
// SQL Server contrôle les autorisations métier.
router.post(
  '/cashiers',
  requireRole('ADMIN', 'MANAGER'),
  ctrl.createCashier
);

// Modification du profil personnel.
router.put('/me', ctrl.updateMe);

// Consultation d'un utilisateur.
// Le controller doit contrôler le périmètre autorisé.
router.get('/:userId', ctrl.getOne);

// Activation et désactivation.
router.put(
  '/:userId/active',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  ctrl.setActive
);

// Route conservée pour la compatibilité.
// L'affectation directe reste indisponible dans le DAL.
router.post(
  '/:userId/company-roles',
  requireRole('SUPER_ADMIN'),
  ctrl.assignCompanyRole
);

// Affectation d'un employé à une boutique.
router.post(
  '/:userId/store-roles',
  requireRole('ADMIN', 'MANAGER'),
  ctrl.assignStoreRole
);

module.exports = router;