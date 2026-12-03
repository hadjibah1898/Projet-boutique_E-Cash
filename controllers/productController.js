
/**
 * @file productController.js
 * @description Contrôleur du module M09.
 *
 * Gestion :
 * - Catégories de produits
 * - Produits par boutique
 * - Stock initial
 * - Lots et péremption
 * - Activation et désactivation
 *
 * Base : GestionsBoutiquesV3
 * @version 3.0.0
 */

'use strict';

const ProductService = require('../services/productService');
const asyncHandler = require('../middleware/asyncHandler');

// ==================================================
// 1. UTILITAIRES INTERNES
// ==================================================

/**
 * Construction d'une erreur HTTP.
 */
function createError(message, statusCode = 400) {

    const error = new Error(message);

    error.statusCode = statusCode;
    error.status = statusCode;

    return error;
}

/**
 * Récupération du contexte sécurisé.
 *
 * Ce contexte doit obligatoirement être fourni
 * par le middleware requireStoreAccess.
 */
function getContext(req) {

    const access = req.storeAccess;

    if (!access) {
        throw createError(
            'Contexte boutique non vérifié.',
            403
        );
    }

    return {
        demandeurId: access.userId,
        entrepriseId: access.companyId,
        boutiqueId: access.storeId
    };
}

/**
 * Identifiant produit.
 *
 * Compatibilité entre les anciennes routes
 * et les nouvelles routes V3.
 */
function getProductId(req) {

    return req.params.produitId ??
        req.params.productId;
}

/**
 * Identifiant catégorie.
 */
function getCategoryId(req) {

    return req.params.categorieProduitId ??
        req.params.categoryId;
}

/**
 * Formatage d'un produit pour le frontend.
 *
 * Les propriétés SQL V3 sont conservées.
 * Les anciennes propriétés sont ajoutées
 * pour faciliter la migration du frontend.
 */
function formatProduct(product) {

    if (!product) {
        return null;
    }

    return {
        ...product,

        _id: product.produitId,

        productId: product.produitId,

        nom: product.vcNomProduit,

        code: product.vcCodeProduit,

        description: product.vcDescription ?? null,

        codeBarre: product.vcCodeBarre ?? null,

        image: product.vcUrlImage ?? null,

        prixVente:
            product.dcPrixVente == null
                ? null
                : Number(product.dcPrixVente),

        quantite:
            product.dcQuantiteDisponible == null
                ? null
                : Number(product.dcQuantiteDisponible),

        seuilAlerte:
            product.dcSeuilAlerteDefaut == null
                ? null
                : Number(product.dcSeuilAlerteDefaut),

        categorie: product.vcNomCategorie ?? null,

        productCategoryId:
            product.categorieProduitId,

        boutique: {
            _id: product.boutiqueId
        },

        uniteMesure: product.vcUniteMesure ?? null,

        symbole: product.vcSymbole ?? null,

        actif:
            product.btActif == null
                ? null
                : Boolean(product.btActif),

        createdAt: product.dtCreation ?? null,

        updatedAt: product.dtLastUpdate ?? null
    };
}

/**
 * Formatage d'une catégorie.
 */
function formatCategory(category) {

    if (!category) {
        return null;
    }

    return {
        ...category,

        _id: category.categorieProduitId,

        productCategoryId:
            category.categorieProduitId,

        nom: category.vcNomCategorie,

        description: category.vcDescription ?? null,

        actif:
            category.btActif == null
                ? null
                : Boolean(category.btActif)
    };
}

/**
 * Formatage d'un lot.
 */
function formatLot(lot) {

    if (!lot) {
        return null;
    }

    return {
        ...lot,

        _id: lot.lotProduitId,

        stockLotId: lot.lotProduitId,

        productId: lot.produitId,

        storeId: lot.boutiqueId,

        nomProduit: lot.vcNomProduit,

        datePeremption: lot.dtPeremption ?? null,

        dtExpirationAt: lot.dtPeremption ?? null,

        dcInitialQuantity:
            lot.dcQuantiteInitiale,

        dcRemainingQuantity:
            lot.dcQuantiteRestante,

        dtReceivedAt: lot.dtReception,

        btEnabled: lot.btActif,

        joursRestants: lot.iJoursRestants
    };
}

/**
 * Adaptation des données produit.
 *
 * Accepte les noms SQL V3 ainsi que certains
 * anciens noms utilisés par React.
 *
 * Aucun identifiant utilisateur ou entreprise
 * n'est récupéré depuis le body.
 */
function mapProductBody(body = {}) {

    return {
        categorieProduitId:
            body.categorieProduitId ??
            body.productCategoryId,

        vcCodeProduit:
            body.vcCodeProduit ??
            body.code ??
            body.vcProductCode,

        vcNomProduit:
            body.vcNomProduit ??
            body.nom ??
            body.vcProductName,

        vcDescription:
            body.vcDescription ??
            body.description ??
            null,

        vcCodeBarre:
            body.vcCodeBarre ??
            body.codeBarre ??
            body.vcBarcode ??
            null,

        vcUrlImage:
            body.vcUrlImage ??
            body.image ??
            body.vcImageUrl ??
            null,

        dcPrixVente:
            body.dcPrixVente ??
            body.prixVente ??
            body.mCurrentSalePrice,

        dcSeuilAlerteDefaut:
            body.dcSeuilAlerteDefaut ??
            body.seuilAlerte ??
            body.dcDefaultAlertThreshold,

        uniteMesureId:
            body.uniteMesureId ??
            body.unitOfMeasureId ??
            null
    };
}

/**
 * Adaptation des données catégorie.
 */
function mapCategoryBody(body = {}) {

    return {
        vcNomCategorie:
            body.vcNomCategorie ??
            body.nom ??
            body.vcCategoryName,

        vcDescription:
            body.vcDescription ??
            body.description ??
            null
    };
}

/**
 * Filtres de consultation.
 */
function getFilters(req) {

    return {
        btActif: req.query.btActif,

        categorieProduitId:
            req.query.categorieProduitId ??
            req.query.productCategoryId
    };
}

/**
 * Recherche dans les résultats autorisés.
 */
function filterProducts(products, search) {

    if (search === undefined || search === '') {
        return products;
    }

    if (typeof search !== 'string') {
        throw createError(
            'Le paramètre de recherche est invalide.'
        );
    }

    const value = search.trim().toLowerCase();

    return products.filter(product => {

        const fields = [
            product.vcNomProduit,
            product.vcCodeProduit,
            product.vcCodeBarre,
            product.vcNomCategorie
        ];

        return fields.some(field =>
            String(field ?? '')
                .toLowerCase()
                .includes(value)
        );
    });
}

/**
 * Validation d'un paramètre de pagination.
 */
function parsePagination(value, fallback, min, max) {

    if (value === undefined) {
        return fallback;
    }

    if (
        typeof value !== 'string' ||
        !/^\d+$/.test(value)
    ) {
        throw createError(
            'Paramètre de pagination invalide.'
        );
    }

    const number = Number(value);

    if (
        !Number.isSafeInteger(number) ||
        number < min ||
        number > max
    ) {
        throw createError(
            'Paramètre de pagination hors limites.'
        );
    }

    return number;
}

// ==================================================
// 2. GESTION DES CATEGORIES
// ==================================================

/**
 * Création d'une catégorie.
 */
exports.createCategory = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const data = mapCategoryBody(req.body);

        const category =
            await ProductService.createCategory(
                context,
                data
            );

        return res.status(201).json({
            success: true,

            message: 'Catégorie créée avec succès.',

            data: formatCategory(category)
        });
    }
);

/**
 * Liste des catégories de la boutique.
 */
exports.listCategories = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const categories =
            await ProductService.listCategories(
                context,
                {
                    btActif: req.query.btActif
                }
            );

        return res.json({
            success: true,

            data: categories.map(formatCategory),

            totalCount: categories.length
        });
    }
);

/**
 * Modification d'une catégorie.
 */
exports.updateCategory = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const category =
            await ProductService.updateCategory(
                context,
                getCategoryId(req),
                mapCategoryBody(req.body)
            );

        return res.json({
            success: true,

            message: 'Catégorie modifiée avec succès.',

            data: formatCategory(category)
        });
    }
);

/**
 * Activation ou désactivation d'une catégorie.
 */
exports.updateCategoryStatus = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const category =
            await ProductService.updateCategoryStatus(
                context,
                getCategoryId(req),
                req.body?.btActif
            );

        return res.json({
            success: true,

            message: 'Statut de la catégorie modifié.',

            data: formatCategory(category)
        });
    }
);

// ==================================================
// 3. GESTION DES PRODUITS
// ==================================================

/**
 * Liste des produits d'une boutique.
 *
 * Prend en charge :
 * - Recherche
 * - Pagination
 * - Filtre par catégorie
 * - Filtre par statut
 */
exports.getAllArticles = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const page = parsePagination(
            req.query.page,
            1,
            1,
            1000000
        );

        const limit = parsePagination(
            req.query.limit,
            15,
            0,
            500
        );

        const products =
            await ProductService.listProducts(
                context,
                getFilters(req)
            );

        const filtered = filterProducts(
            products,
            req.query.search
        );

        const totalCount = filtered.length;

        const start = (page - 1) * limit;

        const paginated =
            limit === 0
                ? filtered
                : filtered.slice(start, start + limit);

        const totalPages =
            limit === 0
                ? 1
                : Math.ceil(totalCount / limit);

        return res.json({
            success: true,

            data: paginated.map(formatProduct),

            page,

            limit,

            totalPages,

            totalCount
        });
    }
);

/**
 * Création d'un produit.
 *
 * Le stock initial est facultatif.
 *
 * SQL Server réalise une seule transaction
 * pour le produit, le stock et les lots.
 */
exports.createProduct = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const body = req.body ?? {};

        const data = {
            ...mapProductBody(body),

            dcQuantiteInitiale:
                body.dcQuantiteInitiale ?? null,

            dcCoutInitial:
                body.dcCoutInitial ?? null,

            dtPeremptionInitiale:
                body.dtPeremptionInitiale ?? null,

            lotsJson:
                body.lotsJson ?? null
        };

        const product =
            await ProductService.createProduct(
                context,
                data
            );

        return res.status(201).json({
            success: true,

            message: 'Produit créé avec succès.',

            data: formatProduct(product)
        });
    }
);

/**
 * Récupération d'un produit.
 */
exports.getOne = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const product =
            await ProductService.getProductById(
                context,
                getProductId(req)
            );

        return res.json({
            success: true,

            data: formatProduct(product)
        });
    }
);

/**
 * Modification des informations d'un produit.
 *
 * Le stock ne peut pas être modifié ici.
 */
exports.updateProduct = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const body = req.body ?? {};

        const forbiddenFields = [
            'quantite',
            'prixAchat',
            'dcQuantiteDisponible',
            'dcQuantiteInitiale',
            'dcCoutInitial',
            'dcPrixAchatMoyen',
            'dtPeremptionInitiale',
            'lotsJson',
            'datePeremption',
            'promo',
            'promoActive',
            'remise',
            'btActif',
            'actif'
        ];

        for (const field of forbiddenFields) {

            if (
                Object.prototype.hasOwnProperty.call(
                    body,
                    field
                )
            ) {
                throw createError(
                    `${field} ne peut pas être modifié ` +
                    'par cette opération.'
                );
            }
        }

        const product =
            await ProductService.updateProduct(
                context,
                getProductId(req),
                mapProductBody(body)
            );

        return res.json({
            success: true,

            message: 'Produit modifié avec succès.',

            data: formatProduct(product)
        });
    }
);

/**
 * Activation ou désactivation d'un produit.
 */
exports.updateProductStatus = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const product =
            await ProductService.updateProductStatus(
                context,
                getProductId(req),
                req.body?.btActif
            );

        return res.json({
            success: true,

            message: 'Statut du produit modifié.',

            data: formatProduct(product)
        });
    }
);

/**
 * Désactivation logique.
 *
 * Les données et l'historique sont conservés.
 */
exports.deleteProduct = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const product =
            await ProductService.deleteProduct(
                context,
                getProductId(req)
            );

        return res.json({
            success: true,

            message: 'Produit désactivé avec succès.',

            data: formatProduct(product)
        });
    }
);

/**
 * Réactivation d'un produit.
 */
exports.reactivateProduct = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const product =
            await ProductService.reactivateProduct(
                context,
                getProductId(req)
            );

        return res.json({
            success: true,

            message: 'Produit réactivé avec succès.',

            data: formatProduct(product)
        });
    }
);

// ==================================================
// 4. INITIALISATION DU STOCK
// ==================================================

/**
 * Initialisation indépendante du stock.
 *
 * Autorisée uniquement si le produit
 * respecte les conditions SQL V3.
 */
exports.initializeStock = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const body = req.body ?? {};

        const result =
            await ProductService.initializeStock(
                context,
                getProductId(req),
                {
                    dcQuantite:
                        body.dcQuantite ?? null,

                    dcPrixAchatUnitaire:
                        body.dcPrixAchatUnitaire ?? null,

                    dtPeremption:
                        body.dtPeremption ?? null,

                    lotsJson:
                        body.lotsJson ?? null
                }
            );

        return res.status(201).json({
            success: true,

            message: 'Stock initialisé avec succès.',

            data: result
        });
    }
);

// ==================================================
// 5. CONSULTATION DES LOTS
// ==================================================

/**
 * Liste des lots d'un produit.
 */
exports.getProductLots = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const lots =
            await ProductService.getProductLots(
                context,
                getProductId(req),
                {
                    btActif: req.query.btActif
                }
            );

        return res.json({
            success: true,

            data: lots.map(formatLot),

            totalCount: lots.length
        });
    }
);

// ==================================================
// 6. CONSULTATION DU STOCK
// ==================================================

/**
 * État du stock d'une boutique.
 */
exports.getStoreStock = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const products =
            await ProductService.getStoreStock(
                context,
                getFilters(req)
            );

        return res.json({
            success: true,

            data: products.map(formatProduct),

            totalCount: products.length
        });
    }
);

/**
 * Produits dont le stock atteint
 * ou descend sous le seuil d'alerte.
 */
exports.getLowStock = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const products =
            await ProductService.getLowStock(
                context
            );

        return res.json({
            success: true,

            data: products.map(formatProduct),

            totalCount: products.length
        });
    }
);

// ==================================================
// 7. RECHERCHE
// ==================================================

/**
 * Recherche dans les produits actifs
 * de la boutique autorisée.
 */
exports.search = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const products =
            await ProductService.listProducts(
                context,
                { btActif: true }
            );

        const filtered = filterProducts(
            products,
            req.query.q
        );

        const limit = parsePagination(
            req.query.limit,
            50,
            1,
            500
        );

        return res.json({
            success: true,

            data: filtered
                .slice(0, limit)
                .map(formatProduct),

            totalCount: filtered.length
        });
    }
);

/**
 * Recherche exacte par code-barres.
 *
 * Aucun accès aux produits d'une autre boutique.
 */
exports.findByBarcode = asyncHandler(
    async (req, res) => {

        const context = getContext(req);

        const barcode = String(
            req.params.barcode ?? ''
        ).trim();

        if (!barcode) {
            throw createError(
                'Le code-barres est obligatoire.'
            );
        }

        const products =
            await ProductService.listProducts(
                context,
                { btActif: true }
            );

        const matches = products.filter(item =>
            String(item.vcCodeBarre ?? '').trim() ===
            barcode
        );

        if (matches.length === 0) {
            throw createError(
                'Produit introuvable.',
                404
            );
        }

        if (matches.length > 1) {
            throw createError(
                'Plusieurs produits correspondent à ce code-barres.',
                409
            );
        }

        return res.json({
            success: true,

            data: formatProduct(matches[0])
        });
    }
);

// ==================================================
// FIN DU MODULE M09
// ==================================================
