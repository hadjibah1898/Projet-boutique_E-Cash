
/**
 * @file productRoutes.js
 * @description Routes du module M09.
 *
 * Produits, catégories, stock initial et lots.
 *
 * Base : GestionsBoutiquesV3
 * @version 3.0.0
 */

'use strict';

const router = require('express').Router();

const ctrl = require('../controllers/productController');

const {
    protect,
    requireRole
} = require('../middleware/authMiddleware');

const {
    requireStoreAccess
} = require('../middleware/storeAccess');

// ==================================================
// 1. AUTHENTIFICATION ET ROLES
// ==================================================

// Toutes les routes nécessitent une authentification.

router.use(protect);

// Utilisateurs autorisés à consulter les produits.

const canRead = requireRole(
    'ADMIN',
    'MANAGER',
    'CASHIER'
);

// Utilisateurs autorisés à effectuer des modifications.

const canWrite = requireRole(
    'ADMIN',
    'MANAGER'
);

// ==================================================
// 2. GESTION DES CATEGORIES
// ==================================================

/**
 * Liste des catégories de la boutique.
 */
router.get(
    '/categories',
    canRead,
    requireStoreAccess,
    ctrl.listCategories
);

/**
 * Création d'une catégorie.
 */
router.post(
    '/categories',
    canWrite,
    requireStoreAccess,
    ctrl.createCategory
);

/**
 * Modification d'une catégorie.
 */
router.put(
    '/categories/:categoryId',
    canWrite,
    requireStoreAccess,
    ctrl.updateCategory
);

/**
 * Activation ou désactivation d'une catégorie.
 */
router.patch(
    '/categories/:categoryId/status',
    canWrite,
    requireStoreAccess,
    ctrl.updateCategoryStatus
);

// ==================================================
// 3. COMPATIBILITE AVEC L'ANCIEN FRONTEND
// ==================================================

/**
 * Ancienne route de consultation des catégories.
 *
 * La consultation reste limitée à une boutique.
 * companyId est contrôlé par requireStoreAccess.
 */
router.get(
    '/company/:companyId/categories',
    canRead,
    requireStoreAccess,
    ctrl.listCategories
);

/**
 * Ancienne route de consultation des produits.
 *
 * Attention : cette route ne retourne plus
 * tous les produits de toutes les boutiques.
 */
router.get(
    '/company/:companyId',
    canRead,
    requireStoreAccess,
    ctrl.getAllArticles
);

// ==================================================
// 4. CONSULTATION DU STOCK
// ==================================================

/**
 * Produits ayant atteint le seuil d'alerte.
 */
router.get(
    '/stock/:storeId/low',
    canRead,
    requireStoreAccess,
    ctrl.getLowStock
);

/**
 * Etat du stock d'une boutique.
 */
router.get(
    '/stock/:storeId',
    canRead,
    requireStoreAccess,
    ctrl.getStoreStock
);

// ==================================================
// 5. RECHERCHE
// ==================================================

/**
 * Recherche de produits.
 */
router.get(
    '/search',
    canRead,
    requireStoreAccess,
    ctrl.search
);

/**
 * Recherche exacte par code-barres.
 */
router.get(
    '/barcode/:barcode',
    canRead,
    requireStoreAccess,
    ctrl.findByBarcode
);

// ==================================================
// 6. INITIALISATION DU STOCK
// ==================================================

/**
 * Initialisation du stock d'un produit existant.
 *
 * SQL Server vérifie les conditions métier :
 * - Stock disponible égal à zéro.
 * - Aucun historique de mouvement.
 * - Aucune initialisation précédente.
 */
router.post(
    '/:productId/initial-stock',
    canWrite,
    requireStoreAccess,
    ctrl.initializeStock
);

// ==================================================
// 7. CONSULTATION DES LOTS
// ==================================================

/**
 * Liste des lots d'un produit dans la boutique.
 */
router.get(
    '/:productId/lots',
    canRead,
    requireStoreAccess,
    ctrl.getProductLots
);

// ==================================================
// 8. ACTIVATION ET DESACTIVATION
// ==================================================

/**
 * Modification du statut d'un produit.
 */
router.patch(
    '/:productId/status',
    canWrite,
    requireStoreAccess,
    ctrl.updateProductStatus
);

/**
 * Réactivation d'un produit.
 */
router.post(
    '/:productId/reactivate',
    canWrite,
    requireStoreAccess,
    ctrl.reactivateProduct
);

// ==================================================
// 9. LISTE ET CREATION DES PRODUITS
// ==================================================

/**
 * Liste des produits de la boutique.
 */
router.get(
    '/',
    canRead,
    requireStoreAccess,
    ctrl.getAllArticles
);

/**
 * Création d'un produit.
 *
 * Trois possibilités :
 * - Sans stock initial.
 * - Avec stock initial simple.
 * - Avec plusieurs lots.
 */
router.post(
    '/',
    canWrite,
    requireStoreAccess,
    ctrl.createProduct
);

// ==================================================
// 10. CRUD PRODUITS
// ==================================================

/**
 * Modification des informations du produit.
 */
router.put(
    '/:productId',
    canWrite,
    requireStoreAccess,
    ctrl.updateProduct
);

/**
 * Désactivation logique du produit.
 *
 * Aucune suppression physique des données.
 */
router.delete(
    '/:productId',
    canWrite,
    requireStoreAccess,
    ctrl.deleteProduct
);

/**
 * Consultation d'un produit.
 *
 * Cette route dynamique doit rester à la fin.
 */
router.get(
    '/:productId',
    canRead,
    requireStoreAccess,
    ctrl.getOne
);

// ==================================================
// EXPORTATION
// ==================================================

module.exports = router;
