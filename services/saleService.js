
/**
 * @file saleService.js
 * @description Service de traitement des ventes.
 * Adaptation progressive vers GestionsBoutiquesV3.
 * @module Services/Sale
 */

const SaleDAL = require('../dal/saleDAL');
const StoreDAL = require('../dal/storeDAL');
const ProductDAL = require('../dal/productDAL');
const ThirdPartyAccountDAL = require('../dal/thirdPartyAccountDAL');

const { notifyLowStock } = require('./notificationService');
const { logAction } = require('./auditLogService');

// =====================================================
// 1. OUTILS INTERNES
// =====================================================

function createError(message, status = 400) {
    const error = new Error(message);

    error.status = status;
    error.statusCode = status;

    return error;
}

function requirePositiveInt(value, name) {
    if (
        (typeof value !== 'number' &&
         typeof value !== 'string') ||
        (typeof value === 'string' &&
         !/^\d+$/.test(value.trim()))
    ) {
        throw createError(`${name} est invalide.`);
    }

    const parsed = Number(value);

    if (
        !Number.isInteger(parsed) ||
        parsed <= 0 ||
        parsed > 2147483647
    ) {
        throw createError(`${name} est invalide.`);
    }

    return parsed;
}

function normalizeRole(value) {
    const role = String(value || '')
        .trim()
        .toUpperCase();

    return role === 'CAISSIER'
        ? 'CASHIER'
        : role;
}

// =====================================================
// 2. VERIFICATION DU CONTEXTE UTILISATEUR
// =====================================================

function getUserContext(user, rawStoreId) {
    if (!user) {
        throw createError(
            'Authentification obligatoire.',
            401
        );
    }

    const roleCode = normalizeRole(user.roleCode);

    if (
        !['ADMIN', 'MANAGER', 'CASHIER']
            .includes(roleCode)
    ) {
        throw createError(
            'Vous ne pouvez pas effectuer de vente.',
            403
        );
    }

    const userId = requirePositiveInt(
        user.userId,
        'userId'
    );

    const companyId = requirePositiveInt(
        user.companyId,
        'companyId'
    );

    const storeId = requirePositiveInt(
        rawStoreId,
        'storeId'
    );

    // Le gerant et le caissier sont limites
    // a leur boutique d'affectation.

    if (
        roleCode !== 'ADMIN' &&
        Number(user.storeId) !== storeId
    ) {
        throw createError(
            'Vous ne pouvez vendre que dans votre boutique.',
            403
        );
    }

    return {
        userId,
        companyId,
        storeId,
        roleCode
    };
}

// =====================================================
// 3. VERIFICATION DE LA BOUTIQUE
// =====================================================

async function verifyStore(context) {
    const store = await StoreDAL.findById(
        context.storeId,
        context.companyId,
        context.userId
    );

    if (!store) {
        throw createError(
            'Boutique introuvable ou accès refusé.',
            404
        );
    }

    if (
        Number(store.companyId) !==
        context.companyId
    ) {
        throw createError(
            'Accès à cette boutique interdit.',
            403
        );
    }

    if (!store.btEnabled) {
        throw createError(
            'Cette boutique est désactivée.',
            409
        );
    }

    return store;
}

// =====================================================
// 4. PREPARATION DES ARTICLES DU PANIER
// =====================================================

async function _prepareDetails(
    storeId,
    companyId,
    details,
    statusCode
) {
    const catalog = (
        await ProductDAL.getSaleCatalog(
            storeId,
            companyId
        )
    ) || [];

    const catalogMap = new Map(
        catalog.map(row => [
            Number(row.productId),
            row
        ])
    );

    const preparedDetails = [];
    const stockWarnings = [];

    let mGrossAmount = 0;
    let mDiscountAmount = 0;

    for (const line of details) {
        const productId = requirePositiveInt(
            line.productId,
            'productId'
        );

        const dcQuantity = Number(
            line.dcQuantity
        );

        if (
            !Number.isFinite(dcQuantity) ||
            dcQuantity <= 0
        ) {
            throw createError(
                'Chaque ligne exige une quantité supérieure à zéro.'
            );
        }

        const catalogRow = catalogMap.get(
            productId
        );

        if (!catalogRow) {
            throw createError(
                `Le produit ${productId} ne fait pas partie du catalogue de cette boutique.`,
                403
            );
        }

        const mUnitSalePrice =
            line.mUnitSalePrice !== undefined &&
            line.mUnitSalePrice !== null

                ? Number(line.mUnitSalePrice)

                : Number(
                    catalogRow.mCurrentSalePrice
                );

        if (
            !Number.isFinite(mUnitSalePrice) ||
            mUnitSalePrice < 0
        ) {
            throw createError(
                'Prix de vente invalide.'
            );
        }

        // Controle historique conserve provisoirement.
        // Le prix d'achat devra etre determine par SQL
        // pendant la migration du module Ventes.

        if (
            line.mUnitPurchasePrice !== undefined &&
            line.mUnitPurchasePrice !== null
        ) {
            const purchasePrice = Number(
                line.mUnitPurchasePrice
            );

            if (
                !Number.isFinite(purchasePrice) ||
                purchasePrice < 0
            ) {
                throw createError(
                    'Prix d’achat invalide.'
                );
            }

            if (mUnitSalePrice < purchasePrice) {
                throw createError(
                    `Prix de vente inférieur au prix d'achat pour « ${catalogRow.vcProductName} ».`
                );
            }
        }

        // Controle de disponibilite.

        const availableQuantity = Number(
            catalogRow.dcAvailableQuantity
        );

        if (
            statusCode !== 'DRAFT' &&
            (
                !Number.isFinite(availableQuantity) ||
                availableQuantity < dcQuantity
            )
        ) {
            throw createError(
                `Stock insuffisant pour « ${catalogRow.vcProductName} ».`,
                409
            );
        }

        const lineDiscount = Number(
            line.mDiscountAmount ?? 0
        );

        const lineGrossAmount =
            dcQuantity * mUnitSalePrice;

        if (
            !Number.isFinite(lineDiscount) ||
            !Number.isFinite(lineGrossAmount) ||
            lineDiscount < 0 ||
            lineDiscount > lineGrossAmount
        ) {
            throw createError(
                'Montant de remise invalide.'
            );
        }

        mGrossAmount += lineGrossAmount;
        mDiscountAmount += lineDiscount;

        preparedDetails.push({
            productId,

            stockLotId:
                line.stockLotId || null,

            dcQuantity,

            mUnitSalePrice,

            mUnitPurchasePrice:
                line.mUnitPurchasePrice ?? null,

            mDiscountAmount:
                lineDiscount
        });

        // Projection du stock apres vente.

        const projected =
            availableQuantity - dcQuantity;

        const threshold = Number(
            catalogRow.alertThreshold || 0
        );

        if (
            statusCode !== 'DRAFT' &&
            projected <= threshold
        ) {
            stockWarnings.push({
                storeId,

                productId,

                productName:
                    catalogRow.vcProductName,

                dcAvailableQuantity:
                    projected,

                threshold
            });
        }
    }

    return {
        preparedDetails,
        stockWarnings,
        mGrossAmount,
        mDiscountAmount
    };
}

// =====================================================
// 5. CREATION D'UNE VENTE
// =====================================================

async function createSale(params) {
    const {
        user,
        storeId,
        cashSessionId,
        customerId = null,
        details = [],
        payments = [],
        statusCode = 'VALIDATED',
        dueDate = null,
        req = null
    } = params;

    const context = getUserContext(
        user,
        storeId
    );

    const auditUser = {
        userId: context.userId,
        companyId: context.companyId,
        storeId: context.storeId
    };

    try {
        // Contrat historique conserve.
        // La vente ADMIN sans session sera traitee
        // pendant la migration du module Ventes.

        if (!cashSessionId) {
            throw createError(
                'Aucune session de caisse ouverte pour cette vente.'
            );
        }

        if (
            !Array.isArray(details) ||
            details.length === 0
        ) {
            throw createError(
                'Le panier est vide.'
            );
        }

        if (!Array.isArray(payments)) {
            throw createError(
                'La liste des paiements est invalide.'
            );
        }

        // 1. Verification SQL de la boutique.

        await verifyStore(context);

        // 2. Preparation du panier.

        const {
            preparedDetails,
            stockWarnings,
            mGrossAmount,
            mDiscountAmount
        } = await _prepareDetails(
            context.storeId,
            context.companyId,
            details,
            statusCode
        );

        // 3. Calcul des montants.

        const mNetAmount =
            mGrossAmount - mDiscountAmount;

        const mPaidAmount = payments.reduce(
            (sum, payment) => {
                const amount = Number(
                    payment.mAmount ?? 0
                );

                if (
                    !Number.isFinite(amount) ||
                    amount < 0
                ) {
                    throw createError(
                        'Montant de paiement invalide.'
                    );
                }

                return sum + amount;
            },
            0
        );

        const mDebtAmount =
            mNetAmount - mPaidAmount;

        if (
            !Number.isFinite(mNetAmount) ||
            !Number.isFinite(mPaidAmount) ||
            mNetAmount < 0
        ) {
            throw createError(
                'Montants de vente invalides.'
            );
        }

        if (mPaidAmount > mNetAmount) {
            throw createError(
                'Le montant encaissé dépasse le net à payer.'
            );
        }

        if (mDebtAmount > 0 && !customerId) {
            throw createError(
                'Vente à crédit : un client est obligatoire.'
            );
        }

        if (mDebtAmount > 0 && !dueDate) {
            throw createError(
                'Vente à crédit : une échéance est obligatoire.'
            );
        }

        let formattedDueDate = null;

        if (dueDate) {
            const date = new Date(dueDate);

            if (Number.isNaN(date.getTime())) {
                throw createError(
                    'Date d’échéance invalide.'
                );
            }

            formattedDueDate = date
                .toISOString()
                .slice(0, 10);
        }

        // 4. Creation de la vente.

        const sale = await SaleDAL.create({
            companyId: context.companyId,

            storeId: context.storeId,

            cashSessionId,

            customerId,

            sellerUserId: context.userId,

            details: preparedDetails,

            payments,

            statusCode
        });

        // 5. Enregistrement de la dette.
        // Contrat historique non atomique conserve
        // jusqu'a la migration du module Ventes.

        if (mDebtAmount > 0) {
            const account =
                await ThirdPartyAccountDAL.getOrCreate({
                    companyId: context.companyId,
                    customerId
                });

            await ThirdPartyAccountDAL.recordMovement({
                thirdPartyAccountId:
                    account.thirdPartyAccountId,

                typeCode: 'CUSTOMER_DEBT',

                mAmount: mDebtAmount,

                saleId: sale.saleId,

                storeId: context.storeId,

                operatedByUserId:
                    context.userId,

                note:
                    `Vente ${sale.vcSaleNumber} à crédit — échéance ${formattedDueDate}`
            });
        }

        // 6. Alertes stock.

        for (const warning of stockWarnings) {
            notifyLowStock(warning).catch(err => {
                console.error(
                    '[SaleService] Alerte stock :',
                    err.message
                );
            });
        }

        // 7. Audit de la vente.

        try {
            await logAction({
                req,

                user: auditUser,

                action: 'CREATE_SALE',

                entity: 'tblSale',

                entityId: sale.saleId,

                status: 'SUCCESS',

                details: {
                    vcSaleNumber:
                        sale.vcSaleNumber,

                    nbArticles:
                        preparedDetails.length,

                    mGrossAmount,

                    mDiscountAmount,

                    mNetAmount,

                    mPaidAmount,

                    mDebtAmount,

                    customerId:
                        customerId || 'COMPTANT',

                    statusCode
                }
            });

        } catch (auditError) {
            console.error(
                '[SaleService] Audit vente :',
                auditError.message
            );
        }

        return {
            ...sale,
            mGrossAmount,
            mDiscountAmount,
            mNetAmount,
            mPaidAmount,
            mDebtAmount
        };

    } catch (error) {
        // Une erreur d'audit ne doit pas masquer
        // l'erreur originale.

        try {
            await logAction({
                req,

                user: auditUser,

                action: 'CREATE_SALE',

                entity: 'tblSale',

                entityId: null,

                status: 'FAILURE',

                errorMessage: error.message,

                details: {
                    nbArticles:
                        details?.length || 0,

                    customerId,

                    storeId: context.storeId
                }
            });

        } catch (auditError) {
            console.error(
                '[SaleService] Audit échec :',
                auditError.message
            );
        }

        throw error;
    }
}

// =====================================================
// 6. FINALISATION D'UNE VENTE BROUILLON
// =====================================================

async function finalizeSale(params) {
    const {
        saleId,
        payments = [],
        user,
        dueDate = null,
        req = null
    } = params;

    if (!user) {
        throw createError(
            'Authentification obligatoire.',
            401
        );
    }

    const roleCode = normalizeRole(
        user.roleCode
    );

    if (
        !['ADMIN', 'MANAGER', 'CASHIER']
            .includes(roleCode)
    ) {
        throw createError(
            'Finalisation de vente interdite.',
            403
        );
    }

    if (!Array.isArray(payments)) {
        throw createError(
            'Liste des paiements invalide.'
        );
    }

    const header = await SaleDAL.getHeader(
        saleId
    );

    if (!header) {
        throw createError(
            'Vente introuvable.',
            404
        );
    }

    // Verification de l'entreprise avant
    // toute modification de la vente.

    if (
        Number(header.companyId) !==
        Number(user.companyId)
    ) {
        throw createError(
            'Vente introuvable ou inaccessible.',
            404
        );
    }

    const context = getUserContext(
        user,
        header.storeId
    );

    await verifyStore(context);

    if (header.IsCancelled) {
        throw createError(
            'Vente annulée : finalisation impossible.',
            409
        );
    }

    let formattedDueDate = null;

    if (dueDate) {
        const date = new Date(dueDate);

        if (Number.isNaN(date.getTime())) {
            throw createError(
                'Date d’échéance invalide.'
            );
        }

        formattedDueDate = date
            .toISOString()
            .slice(0, 10);
    }

    const result = await SaleDAL.finalize(
        saleId,
        payments,
        context.userId
    );

    // Contrat historique conserve.
    // La dette devra etre integree a la meme
    // transaction SQL que la finalisation.

    if (result.mDebtAmount > 0) {
        if (!header.customerId) {
            throw createError(
                'Vente à crédit : un client est obligatoire.'
            );
        }

        const account =
            await ThirdPartyAccountDAL.getOrCreate({
                companyId: context.companyId,

                customerId: header.customerId
            });

        await ThirdPartyAccountDAL.recordMovement({
            thirdPartyAccountId:
                account.thirdPartyAccountId,

            typeCode: 'CUSTOMER_DEBT',

            mAmount: result.mDebtAmount,

            saleId,

            storeId: context.storeId,

            operatedByUserId:
                context.userId,

            note:
                `Finalisation vente ${header.vcSaleNumber}` +
                (
                    formattedDueDate
                        ? ` — échéance ${formattedDueDate}`
                        : ''
                )
        });
    }

    try {
        await logAction({
            req,

            user: {
                userId: context.userId,

                companyId: context.companyId,

                storeId: context.storeId
            },

            action: 'FINALIZE_SALE',

            entity: 'tblSale',

            entityId: saleId,

            status: 'SUCCESS',

            details: {
                mPaidAmount:
                    result.mPaidAmount,

                mDebtAmount:
                    result.mDebtAmount
            }
        });

    } catch (auditError) {
        console.error(
            '[SaleService] Audit finalisation :',
            auditError.message
        );
    }

    return result;
}

// =====================================================
// 7. ANNULATION DES VENTES BROUILLON
// =====================================================

async function annulerVentesBrouillon(
    cashSessionId,
    userId
) {
    const drafts =
        await SaleDAL.getDraftsBySession(
            cashSessionId
        );

    const saleIds = [];

    for (const draft of drafts) {
        try {
            await SaleDAL.cancel(
                draft.saleId,

                userId,

                'Clôture de caisse : commande non encaissée'
            );

            saleIds.push(
                draft.saleId
            );

        } catch (err) {
            console.error(
                `[SaleService] Annulation du brouillon ${draft.saleId} impossible :`,
                err.message
            );
        }
    }

    return {
        cancelled: saleIds.length,
        saleIds
    };
}

// =====================================================
// 8. HISTORIQUE DES VENTES
// =====================================================

async function getHistorique(params) {
    const {
        storeId,
        companyId,
        limit = 100
    } = params;

    if (!storeId && !companyId) {
        throw createError(
            'storeId ou companyId est obligatoire pour lister les ventes.'
        );
    }

    const sales = await SaleDAL.getByStore(
        storeId,
        companyId,
        { limit }
    );

    return {
        ventes: sales,

        totalCount: sales.length,

        totalPages: 1,

        currentPage: 1
    };
}

// =====================================================
// 9. EXPORTS
// =====================================================

module.exports = {
    createSale,
    finalizeSale,
    annulerVentesBrouillon,
    getHistorique
};
