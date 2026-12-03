
/**
 * @file productService.js
 * @description Service métier du module M09.
 * Produits, catégories, lots et stock initial.
 * @version 3.0.0
 */

'use strict';

const ProductDAL = require('../dal/productDAL');

class ProductService {

    // ==================================================
    // 1. UTILITAIRES DE VALIDATION
    // ==================================================

    static _error(message, statusCode = 400) {
        const error = new Error(message);

        error.statusCode = statusCode;
        error.status = statusCode;

        return error;
    }

    static _positiveInt(value, name) {

        if (
            !['string', 'number'].includes(typeof value) ||
            !/^\d+$/.test(String(value))
        ) {
            throw this._error(`${name} est invalide.`);
        }

        const id = Number(value);

        if (
            !Number.isSafeInteger(id) ||
            id <= 0 ||
            id > 2147483647
        ) {
            throw this._error(`${name} est invalide.`);
        }

        return id;
    }

    static _productId(value) {

        if (
            !['string', 'number'].includes(typeof value) ||
            !/^\d+$/.test(String(value))
        ) {
            throw this._error('produitId est invalide.');
        }

        const id = Number(value);

        if (!Number.isSafeInteger(id) || id <= 0) {
            throw this._error('produitId est invalide.');
        }

        return id;
    }

    static _context(context = {}) {

        return {
            demandeurId: this._positiveInt(
                context.demandeurId,
                'demandeurId'
            ),

            entrepriseId: this._positiveInt(
                context.entrepriseId,
                'entrepriseId'
            ),

            boutiqueId: this._positiveInt(
                context.boutiqueId,
                'boutiqueId'
            )
        };
    }

    static _text(value, name, max, required = false) {

        if (value === null || value === undefined) {
            if (required) {
                throw this._error(`${name} est obligatoire.`);
            }

            return null;
        }

        if (typeof value !== 'string') {
            throw this._error(`${name} doit être un texte.`);
        }

        const text = value.trim();

        if (!text) {
            if (required) {
                throw this._error(`${name} est obligatoire.`);
            }

            return null;
        }

        if (max && text.length > max) {
            throw this._error(
                `${name} ne doit pas dépasser ${max} caractères.`
            );
        }

        return text;
    }

    static _decimal(
        value,
        name,
        scale,
        required = false,
        strictlyPositive = false
    ) {

        if (value === null || value === undefined || value === '') {
            if (required) {
                throw this._error(`${name} est obligatoire.`);
            }

            return null;
        }

        if (!['number', 'string'].includes(typeof value)) {
            throw this._error(`${name} est invalide.`);
        }

        const pattern = new RegExp(
            `^\\d+(\\.\\d{1,${scale}})?$`
        );

        if (!pattern.test(String(value))) {
            throw this._error(
                `${name} doit être un nombre positif ou nul ` +
                `avec au maximum ${scale} décimales.`
            );
        }

        const number = Number(value);

        if (
            !Number.isFinite(number) ||
            number < 0 ||
            number >= Math.pow(10, 18 - scale) ||
            !Number.isSafeInteger(
                Math.round(number * Math.pow(10, scale))
            )
        ) {
            throw this._error(`${name} est invalide.`);
        }

        if (strictlyPositive && number <= 0) {
            throw this._error(
                `${name} doit être strictement supérieur à zéro.`
            );
        }

        return number;
    }

    static _boolean(value, required = false) {

        if (value === undefined || value === null) {
            if (required) {
                throw this._error('btActif est obligatoire.');
            }

            return null;
        }

        if (
            value === true ||
            value === 1 ||
            value === '1' ||
            value === 'true'
        ) {
            return true;
        }

        if (
            value === false ||
            value === 0 ||
            value === '0' ||
            value === 'false'
        ) {
            return false;
        }

        throw this._error('btActif est invalide.');
    }

    static _date(value, required = false) {

        if (value === undefined || value === null || value === '') {

            if (required) {
                throw this._error(
                    'La date de péremption est obligatoire.'
                );
            }

            return null;
        }

        if (
            typeof value !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(value)
        ) {
            throw this._error(
                'La date doit respecter le format AAAA-MM-JJ.'
            );
        }

        const date = new Date(`${value}T00:00:00.000Z`);

        if (
            Number.isNaN(date.getTime()) ||
            date.toISOString().slice(0, 10) !== value
        ) {
            throw this._error('Date de péremption invalide.');
        }

        const today = new Date()
            .toISOString()
            .slice(0, 10);

        if (value <= today) {
            throw this._error(
                'La date de péremption doit être future.'
            );
        }

        return value;
    }

    // ==================================================
    // 2. VALIDATION DES LOTS
    // ==================================================

    static _validateLots(value) {

        if (value === null || value === undefined) {
            return null;
        }

        let lots = value;

        if (typeof lots === 'string') {
            try {
                lots = JSON.parse(lots);
            } catch {
                throw this._error('JSON des lots invalide.');
            }
        }

        if (
            !Array.isArray(lots) ||
            lots.length === 0 ||
            lots.length > 1000
        ) {
            throw this._error(
                'La liste doit contenir entre 1 et 1000 lots.'
            );
        }

        const dates = new Set();

        return lots.map((lot, index) => {

            if (
                !lot ||
                typeof lot !== 'object' ||
                Array.isArray(lot)
            ) {
                throw this._error(`Lot ${index + 1} invalide.`);
            }

            const quantite = this._decimal(
                lot.quantite,
                `Quantité du lot ${index + 1}`,
                3,
                true,
                true
            );

            const cout = this._decimal(
                lot.cout,
                `Coût du lot ${index + 1}`,
                2,
                true
            );

            const peremption = this._date(
                lot.peremption,
                true
            );

            if (dates.has(peremption)) {
                throw this._error(
                    'Les dates de péremption doivent être distinctes.'
                );
            }

            dates.add(peremption);

            return {
                quantite,
                cout,
                peremption
            };
        });
    }

    // ==================================================
    // 3. VALIDATION DU STOCK INITIAL
    // ==================================================

    static _initialStock(data = {}, required = false) {

        const lots = this._validateLots(data.lotsJson);

        const quantite = this._decimal(
            data.dcQuantite,
            'Quantité initiale',
            3
        );

        const cout = this._decimal(
            data.dcPrixAchatUnitaire,
            'Coût initial',
            2
        );

        const peremption = this._date(
            data.dtPeremption
        );

        const hasSimple =
            quantite !== null ||
            cout !== null ||
            peremption !== null;

        if (lots !== null && hasSimple) {
            throw this._error(
                'Utiliser soit les lots, soit le stock initial simple.'
            );
        }

        if (hasSimple) {

            if (quantite === null || quantite <= 0) {
                throw this._error(
                    'La quantité initiale doit être supérieure à zéro.'
                );
            }

            if (cout === null) {
                throw this._error(
                    'Le coût initial est obligatoire.'
                );
            }
        }

        if (required && !hasSimple && lots === null) {
            throw this._error(
                'Les informations du stock initial sont obligatoires.'
            );
        }

        return {
            dcQuantite: quantite,
            dcPrixAchatUnitaire: cout,
            dtPeremption: peremption,
            lotsJson: lots
        };
    }

    // ==================================================
    // 4. VALIDATION DES INFORMATIONS PRODUIT
    // ==================================================

    static _productData(data = {}, isCreation = false) {

        return {
            categorieProduitId: this._positiveInt(
                data.categorieProduitId,
                'categorieProduitId'
            ),

            vcCodeProduit: this._text(
                data.vcCodeProduit,
                'Code produit',
                20,
                true
            ),

            vcNomProduit: this._text(
                data.vcNomProduit,
                'Nom produit',
                100,
                true
            ),

            vcDescription: this._text(
                data.vcDescription,
                'Description',
                200
            ),

            vcCodeBarre: this._text(
                data.vcCodeBarre,
                'Code-barres',
                100
            ),

            vcUrlImage: this._text(
                data.vcUrlImage,
                'URL image',
                255
            ),

            dcPrixVente: this._decimal(
                data.dcPrixVente,
                'Prix de vente',
                2,
                true
            ),

            dcSeuilAlerteDefaut: this._decimal(
                data.dcSeuilAlerteDefaut ??
                    (isCreation ? 0 : null),
                'Seuil d’alerte',
                3,
                true
            ),

            uniteMesureId:
                data.uniteMesureId == null
                    ? null
                    : this._positiveInt(
                        data.uniteMesureId,
                        'uniteMesureId'
                    )
        };
    }

    // ==================================================
    // 5. GESTION DES CATEGORIES
    // ==================================================

    static async createCategory(context, data = {}) {

        return ProductDAL.createCategory({
            ...this._context(context),

            vcNomCategorie: this._text(
                data.vcNomCategorie,
                'Nom catégorie',
                null,
                true
            ),

            vcDescription: this._text(
                data.vcDescription,
                'Description',
                null
            )
        });
    }

    static async listCategories(context, filters = {}) {

        return ProductDAL.listCategories({
            ...this._context(context),

            btActif: this._boolean(filters.btActif)
        });
    }

    static async updateCategory(
        context,
        categorieProduitId,
        data = {}
    ) {

        return ProductDAL.updateCategory({
            ...this._context(context),

            categorieProduitId: this._positiveInt(
                categorieProduitId,
                'categorieProduitId'
            ),

            vcNomCategorie: this._text(
                data.vcNomCategorie,
                'Nom catégorie',
                null,
                true
            ),

            vcDescription: this._text(
                data.vcDescription,
                'Description',
                null
            )
        });
    }

    static async updateCategoryStatus(
        context,
        categorieProduitId,
        btActif
    ) {

        return ProductDAL.updateCategoryStatus({
            ...this._context(context),

            categorieProduitId: this._positiveInt(
                categorieProduitId,
                'categorieProduitId'
            ),

            btActif: this._boolean(btActif, true)
        });
    }

    // ==================================================
    // 6. GESTION DES PRODUITS
    // ==================================================

    static async createProduct(context, data = {}) {

        const product = this._productData(data, true);

        const stock = this._initialStock({
            dcQuantite: data.dcQuantiteInitiale,

            dcPrixAchatUnitaire: data.dcCoutInitial,

            dtPeremption: data.dtPeremptionInitiale,

            lotsJson: data.lotsJson
        });

        /*
         * Un seul appel SQL.
         * uspCreerProduit gère toute la transaction.
         */

        return ProductDAL.create({
            ...this._context(context),
            ...product,

            dcQuantiteInitiale: stock.dcQuantite,

            dcCoutInitial: stock.dcPrixAchatUnitaire,

            dtPeremptionInitiale: stock.dtPeremption,

            lotsJson: stock.lotsJson
        });
    }

    static async listProducts(context, filters = {}) {

        return ProductDAL.listProducts({
            ...this._context(context),

            btActif: this._boolean(filters.btActif),

            categorieProduitId:
                filters.categorieProduitId == null
                    ? null
                    : this._positiveInt(
                        filters.categorieProduitId,
                        'categorieProduitId'
                    )
        });
    }

    static async getProductById(context, produitId) {

        const product = await ProductDAL.findById({
            ...this._context(context),

            produitId: this._productId(produitId)
        });

        if (!product) {
            throw this._error('Produit introuvable.', 404);
        }

        return product;
    }

    static async updateProduct(
        context,
        produitId,
        data = {}
    ) {

        const forbiddenFields = [
            'dcQuantiteDisponible',
            'dcQuantiteInitiale',
            'dcCoutInitial',
            'dcPrixAchatMoyen',
            'dtPeremptionInitiale',
            'lotsJson'
        ];

        for (const field of forbiddenFields) {

            if (
                Object.prototype.hasOwnProperty.call(
                    data,
                    field
                )
            ) {
                throw this._error(
                    `${field} ne peut pas être modifié ` +
                    'par la modification du produit.'
                );
            }
        }

        return ProductDAL.update({
            ...this._context(context),

            produitId: this._productId(produitId),

            ...this._productData(data)
        });
    }

    static async updateProductStatus(
        context,
        produitId,
        btActif
    ) {

        return ProductDAL.updateStatus({
            ...this._context(context),

            produitId: this._productId(produitId),

            btActif: this._boolean(btActif, true)
        });
    }

    static async deleteProduct(context, produitId) {

        return this.updateProductStatus(
            context,
            produitId,
            false
        );
    }

    static async reactivateProduct(context, produitId) {

        return this.updateProductStatus(
            context,
            produitId,
            true
        );
    }

    // ==================================================
    // 7. INITIALISATION DU STOCK
    // ==================================================

    static async initializeStock(
        context,
        produitId,
        data = {}
    ) {

        const stock = this._initialStock(data, true);

        return ProductDAL.initializeStock({
            ...this._context(context),

            produitId: this._productId(produitId),

            ...stock
        });
    }

    // ==================================================
    // 8. CONSULTATION DES LOTS
    // ==================================================

    static async getProductLots(
        context,
        produitId,
        filters = {}
    ) {

        return ProductDAL.getProductLots({
            ...this._context(context),

            produitId: this._productId(produitId),

            btActif: this._boolean(filters.btActif)
        });
    }

    // ==================================================
    // 9. CONSULTATION DU STOCK
    // ==================================================

    static async getStoreStock(context, filters = {}) {

        return this.listProducts(context, filters);
    }

    static async getLowStock(context) {

        const products = await this.listProducts(
            context,
            { btActif: true }
        );

        return products.filter(product => {

            const stock = Number(
                product.dcQuantiteDisponible
            );

            const seuil = Number(
                product.dcSeuilAlerteDefaut
            );

            return (
                Number.isFinite(stock) &&
                Number.isFinite(seuil) &&
                stock <= seuil
            );
        });
    }
}

module.exports = ProductService;
