
/**
 * @file companyRoutes.js
 * @description Routes entreprises - GestionsBoutiquesV3.
 *
 * @module Routes/Company
 */

const router = require('express').Router();

const ctrl = require('../controllers/companyController');

const {
  protect,
  requireRole
} = require('../middleware/authMiddleware');


/**
 * Toutes les routes nécessitent une authentification.
 */
router.use(protect);


/**
 * Entreprise de l'utilisateur connecté.
 */
router.get(
  '/mine',
  requireRole(
    'SUPER_ADMIN',
    'ADMIN',
    'MANAGER',
    'CASHIER'
  ),
  ctrl.getMine
);


/**
 * Liste globale des entreprises.
 */
router.get(
  '/',
  requireRole('SUPER_ADMIN'),
  ctrl.getAll
);


/**
 * ============================================================
 * NOUVEAU : CONSULTATION DU PARC DES ENTREPRISES
 * ============================================================
 *
 * SUPER_ADMIN uniquement.
 *
 * GET /api/companies/parc
 * GET /api/companies/parc?active=true
 * GET /api/companies/parc?active=false
 *
 * Exploite la vue dbo.vwEntrepriseParc
 * via dbo.uspObtenirEntrepriseParc.
 */
router.get(
  '/parc',
  requireRole('SUPER_ADMIN'),
  ctrl.getParc
);


/**
 * ============================================================
 * NOUVEAU : FICHE DETAILLEE D'UNE ENTREPRISE
 * ============================================================
 *
 * SUPER_ADMIN uniquement.
 *
 * GET /api/companies/parc/:companyId
 *
 * Permet de consulter une entreprise active
 * ou désactivée avec ses indicateurs.
 */
router.get(
  '/parc/:companyId',
  requireRole('SUPER_ADMIN'),
  ctrl.getParcById
);


/**
 * Consultation d'une entreprise.
 */
router.get(
  '/:companyId',
  requireRole(
    'SUPER_ADMIN',
    'ADMIN',
    'MANAGER',
    'CASHIER'
  ),
  ctrl.getOne
);


/**
 * Création directe interdite.
 *
 * Route conservée pour retourner une erreur
 * explicite aux anciens clients.
 */
router.post(
  '/',
  ctrl.create
);


/**
 * Modification des informations administratives.
 */
router.put(
  '/:companyId',
  requireRole(
    'SUPER_ADMIN',
    'ADMIN'
  ),
  ctrl.update
);


/**
 * Activation ou désactivation logique.
 */
router.patch(
  '/:companyId/status',
  requireRole('SUPER_ADMIN'),
  ctrl.setActive
);


/**
 * Désactivation logique.
 *
 * Aucune suppression physique.
 */
router.delete(
  '/:companyId',
  requireRole('SUPER_ADMIN'),
  ctrl.remove
);


module.exports = router;
