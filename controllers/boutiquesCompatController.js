
/**
 * @file boutiquesCompatController.js
 * @description Compatibilite /api/boutiques.
 * @module Controllers/BoutiquesCompat
 */

const StoreDAL = require('../dal/storeDAL');
const UserStoreDAL = require('../dal/userStoreDAL');
const asyncHandler = require('../middleware/asyncHandler');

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
        throw createError(
            `${name} doit être un entier positif.`
        );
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

function normalizeRole(roleCode) {
    const code = String(roleCode || '')
        .trim()
        .toUpperCase();

    return code === 'CAISSIER' ? 'CASHIER' : code;
}

function normalizeBoolean(value) {
    if (value === true || value === 1) {
        return true;
    }

    if (value === false || value === 0) {
        return false;
    }

    throw createError(
        'Le statut de la boutique est invalide.'
    );
}

function getBody(req) {
    const body = req.body ?? {};

    if (
        typeof body !== 'object' ||
        Array.isArray(body)
    ) {
        throw createError('Corps de requête invalide.');
    }

    return body;
}

function requireAllowedRole(req, ...roles) {
    if (!req.user) {
        throw createError(
            'Authentification obligatoire.',
            401
        );
    }

    const roleCode = normalizeRole(req.user.roleCode);

    if (!roles.map(normalizeRole).includes(roleCode)) {
        throw createError(
            'Vous ne disposez pas des autorisations nécessaires.',
            403
        );
    }

    return roleCode;
}

// =====================================================
// 2. CONTEXTE AUTHENTIFIE
// =====================================================

function getContext(req) {
    const roleCode = requireAllowedRole(
        req,
        'ADMIN',
        'MANAGER',
        'CASHIER'
    );

    const userId = requirePositiveInt(
        req.user.userId,
        'userId'
    );

    const companyId = Number(req.user.companyId);

    if (
        !Number.isInteger(companyId) ||
        companyId <= 0 ||
        companyId > 2147483647
    ) {
        throw createError(
            'Aucune entreprise associée à votre compte.',
            403
        );
    }

    for (const source of [
        req.body,
        req.query,
        req.params
    ]) {
        if (!source) continue;

        for (const field of [
            'companyId',
            'entrepriseId'
        ]) {
            if (
                !Object.prototype.hasOwnProperty.call(
                    source,
                    field
                )
            ) {
                continue;
            }

            const requestedId = requirePositiveInt(
                source[field],
                field
            );

            if (requestedId !== companyId) {
                throw createError(
                    'Accès à une autre entreprise interdit.',
                    403
                );
            }
        }
    }

    return {
        userId,
        companyId,
        roleCode
    };
}

function getCurrentStoreId(req) {
    const storeId = Number(req.user?.storeId);

    if (
        !Number.isInteger(storeId) ||
        storeId <= 0 ||
        storeId > 2147483647
    ) {
        throw createError(
            'Aucune boutique autorisée dans votre session.',
            403
        );
    }

    return storeId;
}

function verifyEmployeeStore(req, context, storeId) {
    if (
        context.roleCode !== 'ADMIN' &&
        getCurrentStoreId(req) !== storeId
    ) {
        throw createError(
            'Vous ne pouvez accéder qu’à votre boutique.',
            403
        );
    }
}

// =====================================================
// 3. MAPPING VERS LE FRONTEND
// =====================================================

function mapStoreType(value) {
    const code = String(value || '')
        .trim()
        .toUpperCase();

    if (
        code === 'STORE' ||
        code === 'CENTRALE' ||
        code === 'MAGASIN_PRINCIPAL'
    ) {
        return 'Centrale';
    }

    if (
        code === 'SECONDARY' ||
        code === 'SECONDAIRE'
    ) {
        return 'Secondaire';
    }

    return null;
}

function isStoreActive(row) {
    const value = row.btEnabled ?? row.btActif;

    return value === true || value === 1;
}

function mapStore(
    row,
    vendeurs = [],
    vendeursDisponibles = true
) {
    if (!row) return null;

    const storeId = row.storeId ?? row.boutiqueId;

    return {
        _id: storeId,

        storeId,

        companyId:
            row.companyId ?? row.entrepriseId,

        nom:
            row.vcStoreName ?? row.vcNomBoutique,

        code:
            row.vcStoreCode ?? row.vcCodeBoutique,

        type: mapStoreType(
            row.storeTypeCode ??
            row.vcCodeTypeBoutique
        ),

        adresse:
            row.vcAddress ??
            row.vcAdresse ??
            '',

        active: isStoreActive(row),

        vendeurs,

        vendeursDisponibles,

        createdAt:
            row.dtCreatedAt ??
            row.dtCreation ??
            null,

        updatedAt:
            row.dtLastUpdated ??
            row.dtLastUpdate ??
            null
    };
}

function assertCompanyStore(store, companyId) {
    if (!store) {
        throw createError(
            'Boutique introuvable.',
            404
        );
    }

    const storeCompanyId = Number(
        store.companyId ?? store.entrepriseId
    );

    if (storeCompanyId !== companyId) {
        throw createError(
            'Boutique introuvable.',
            404
        );
    }

    return store;
}

async function findCompanyStore(storeId, context) {
    const store = await StoreDAL.findById(
        storeId,
        context.companyId,
        context.userId
    );

    assertCompanyStore(
        store,
        context.companyId
    );

    if (
        context.roleCode !== 'ADMIN' &&
        !isStoreActive(store)
    ) {
        throw createError(
            'Cette boutique est désactivée.',
            403
        );
    }

    return store;
}

// =====================================================
// 4. GESTION DES GERANTS
// =====================================================

async function getManagers(storeId, userId) {
    const users = await UserStoreDAL.listUsers(
        storeId,
        userId,
        true
    );

    return (users || [])
        .filter(user => {
            const roleCode = normalizeRole(
                user.roleCode ?? user.vcCodeRole
            );

            return roleCode === 'MANAGER';
        })
        .map(user => ({
            _id: user.userId,

            userId: user.userId,

            nom: (
                `${user.vcFirstName || ''} ` +
                `${user.vcLastName || ''}`
            ).trim() || user.vcEmail || 'Gérant',

            role: 'MANAGER',

            roleCode: 'MANAGER'
        }));
}

async function mapStoreWithManagers(row, context) {
    assertCompanyStore(
        row,
        context.companyId
    );

    if (
        context.roleCode !== 'ADMIN' ||
        !isStoreActive(row)
    ) {
        return mapStore(row, [], false);
    }

    const storeId = requirePositiveInt(
        row.storeId ?? row.boutiqueId,
        'storeId'
    );

    const managers = await getManagers(
        storeId,
        context.userId
    );

    return mapStore(row, managers, true);
}

function parseManagers(body) {
    if (
        !Object.prototype.hasOwnProperty.call(
            body,
            'vendeurs'
        )
    ) {
        return undefined;
    }

    if (!Array.isArray(body.vendeurs)) {
        throw createError(
            'La liste des gérants doit être un tableau.'
        );
    }

    return [
        ...new Set(
            body.vendeurs.map((value, index) => {
                const rawId =
                    value !== null &&
                    typeof value === 'object'
                        ? value.userId ?? value._id
                        : value;

                return requirePositiveInt(
                    rawId,
                    `vendeurs[${index}]`
                );
            })
        )
    ];
}

// =====================================================
// 5. VALIDATION DES DONNEES
// =====================================================

function validateAndNormalizeCode(rawCode) {
    if (
        typeof rawCode !== 'string' ||
        !rawCode.trim()
    ) {
        throw createError(
            'Le code boutique est obligatoire.'
        );
    }

    const code = rawCode.trim().toUpperCase();

    if (code.length > 20) {
        throw createError(
            'Le code boutique ne doit pas dépasser 20 caractères.'
        );
    }

    if (!/^[A-Z0-9_-]+$/.test(code)) {
        throw createError(
            'Le code boutique contient des caractères non autorisés.'
        );
    }

    return code;
}

function validateStoreName(value) {
    if (
        typeof value !== 'string' ||
        !value.trim()
    ) {
        throw createError(
            'Le nom de la boutique est obligatoire.'
        );
    }

    const name = value.trim();

    if (name.length > 60) {
        throw createError(
            'Le nom ne doit pas dépasser 60 caractères.'
        );
    }

    return name;
}

function validateAddress(value) {
    // Une adresse vide permet d'effacer
    // l'ancienne adresse.

    if (value === null) {
        return '';
    }

    if (typeof value !== 'string') {
        throw createError('Adresse invalide.');
    }

    const address = value.trim();

    if (address.length > 150) {
        throw createError(
            'L’adresse ne doit pas dépasser 150 caractères.'
        );
    }

    return address;
}

function normalizeStoreType(value) {
    const code = String(value || '')
        .trim()
        .toUpperCase();

    if (
        code === 'CENTRALE' ||
        code === 'STORE' ||
        code === 'MAGASIN_PRINCIPAL'
    ) {
        return 'STORE';
    }

    if (
        code === 'SECONDAIRE' ||
        code === 'SECONDARY'
    ) {
        return 'SECONDARY';
    }

    throw createError(
        'Le type de boutique est invalide.'
    );
}

function parseStatus(body) {
    let status;

    for (const field of [
        'active',
        'btEnabled',
        'btActif'
    ]) {
        if (
            !Object.prototype.hasOwnProperty.call(
                body,
                field
            )
        ) {
            continue;
        }

        const value = normalizeBoolean(body[field]);

        if (
            status !== undefined &&
            status !== value
        ) {
            throw createError(
                'Les valeurs du statut sont contradictoires.'
            );
        }

        status = value;
    }

    return status;
}

function parseStatusFilter(query) {
    let status;

    for (const field of [
        'active',
        'btEnabled',
        'btActif'
    ]) {
        const value = query?.[field];

        if (value === undefined) continue;

        let parsed;

        if (value === 'true' || value === '1') {
            parsed = true;
        } else if (
            value === 'false' ||
            value === '0'
        ) {
            parsed = false;
        } else {
            throw createError(
                'Le filtre de statut est invalide.'
            );
        }

        if (
            status !== undefined &&
            status !== parsed
        ) {
            throw createError(
                'Les filtres de statut sont contradictoires.'
            );
        }

        status = parsed;
    }

    return status ?? null;
}

function mapPayload(body, creation = false) {
    const data = {};

    const rawName =
        body.nom ??
        body.vcStoreName ??
        body.vcNomBoutique;

    const rawCode =
        body.code ??
        body.vcStoreCode ??
        body.codeBoutique ??
        body.vcCodeBoutique;

    const rawType =
        body.type ??
        body.storeTypeCode ??
        body.vcCodeTypeBoutique;

    if (creation) {
        data.vcStoreCode =
            validateAndNormalizeCode(rawCode);

        data.vcStoreName =
            validateStoreName(rawName);

        data.storeTypeCode =
            normalizeStoreType(rawType ?? 'Secondaire');

    } else if (rawName !== undefined) {
        data.vcStoreName =
            validateStoreName(rawName);
    }

    const address =
        body.adresse !== undefined
            ? body.adresse
            : body.vcAddress !== undefined
                ? body.vcAddress
                : body.vcAdresse;

    if (address !== undefined) {
        data.vcAddress = validateAddress(address);
    }

    // Aucun champ ville, telephone,
    // latitude ou longitude dans la V3.

    return data;
}

// =====================================================
// 6. LISTER LES BOUTIQUES
// =====================================================

exports.getAll = asyncHandler(async (req, res) => {
    const context = getContext(req);

    const status = parseStatusFilter(req.query);

    if (context.roleCode === 'ADMIN') {
        const rows = await StoreDAL.listByStatus(
            context.companyId,
            status,
            context.userId
        );

        const mapped = await Promise.all(
            rows.map(row =>
                mapStoreWithManagers(row, context)
            )
        );

        return res.json({
            success: true,
            data: mapped
        });
    }

    if (status === false) {
        return res.json({
            success: true,
            data: []
        });
    }

    const storeId = getCurrentStoreId(req);

    const store = await findCompanyStore(
        storeId,
        context
    );

    return res.json({
        success: true,
        data: [mapStore(store, [], false)]
    });
});

// =====================================================
// 7. DETAILS D'UNE BOUTIQUE
// =====================================================

exports.getOne = asyncHandler(async (req, res) => {
    const context = getContext(req);

    const storeId = requirePositiveInt(
        req.params.id,
        'storeId'
    );

    verifyEmployeeStore(
        req,
        context,
        storeId
    );

    const store = await findCompanyStore(
        storeId,
        context
    );

    const data = await mapStoreWithManagers(
        store,
        context
    );

    return res.json({
        success: true,
        data
    });
});

// =====================================================
// 8. CREER UNE BOUTIQUE
// =====================================================

exports.create = asyncHandler(async (req, res) => {
    requireAllowedRole(req, 'ADMIN');

    const context = getContext(req);
    const body = getBody(req);

    const managers = parseManagers(body);
    const data = mapPayload(body, true);

    const created = await StoreDAL.create(
        {
            ...data,

            companyId: context.companyId,

            createdByUserId: context.userId
        },
        context.userId
    );

    assertCompanyStore(
        created,
        context.companyId
    );

    const storeId = requirePositiveInt(
        created.storeId,
        'storeId'
    );

    // La creation de la boutique et la
    // synchronisation sont deux operations distinctes.

    if (
        managers !== undefined &&
        managers.length > 0
    ) {
        try {
            await UserStoreDAL.syncManagers(
                storeId,
                managers,
                context.userId
            );

        } catch (err) {
            console.error(
                '[BOUTIQUE] Synchronisation après création échouée.',
                {
                    storeId,
                    sqlNumber:
                        err.sqlNumber ??
                        err.number ??
                        null
                }
            );

            return res.status(409).json({
                success: false,

                partialSuccess: true,

                storeCreated: true,

                managersSynchronized: false,

                message:
                    'La boutique a été créée, mais les gérants n’ont pas pu être synchronisés.',

                data: mapStore(
                    created,
                    [],
                    false
                )
            });
        }
    }

    let responseData;

    try {
        responseData = await mapStoreWithManagers(
            created,
            context
        );
    } catch (err) {
        console.error(
            '[BOUTIQUE] Lecture des gérants après création échouée.',
            { storeId }
        );

        return res.status(201).json({
            success: true,

            storeCreated: true,

            warning:
                'Boutique créée, mais la liste des gérants est temporairement indisponible.',

            data: mapStore(created, [], false)
        });
    }

    return res.status(201).json({
        success: true,

        message: 'Boutique créée avec succès.',

        data: responseData
    });
});

// =====================================================
// 9. MODIFIER UNE BOUTIQUE
// =====================================================

exports.update = asyncHandler(async (req, res) => {
    requireAllowedRole(req, 'ADMIN');

    const context = getContext(req);
    const body = getBody(req);

    const storeId = requirePositiveInt(
        req.params.id,
        'storeId'
    );

    const managers = parseManagers(body);

    const data = mapPayload(body, false);

    const status = parseStatus(body);

    const hasStoreChanges =
        Object.keys(data).length > 0;

    const hasStatusChange =
        status !== undefined;

    if (
        !hasStoreChanges &&
        !hasStatusChange &&
        managers === undefined
    ) {
        throw createError(
            'Aucune donnée valide à modifier.'
        );
    }

    const store = await findCompanyStore(
        storeId,
        context
    );

    // Un formulaire historique peut renvoyer
    // le statut actuel sans demander sa modification.

    const actualStatusChange =
        hasStatusChange &&
        status !== isStoreActive(store);

    if (
        actualStatusChange &&
        (
            hasStoreChanges ||
            managers !== undefined
        )
    ) {
        throw createError(
            'Le changement de statut doit être effectué séparément des informations et des gérants.'
        );
    }

    if (
        managers !== undefined &&
        !isStoreActive(store)
    ) {
        throw createError(
            'Impossible de synchroniser les gérants d’une boutique désactivée.',
            409
        );
    }

    let updated = store;

    // Modification des informations

    if (hasStoreChanges) {
        updated = await StoreDAL.update(
            storeId,
            data,
            context.companyId,
            context.userId
        );

        assertCompanyStore(
            updated,
            context.companyId
        );
    }

    // Modification du statut

    if (
        hasStatusChange &&
        !hasStoreChanges &&
        managers === undefined
    ) {
        await StoreDAL.setActive(
            storeId,
            status,
            context.companyId,
            context.userId
        );

        updated = await findCompanyStore(
            storeId,
            context
        );
    }

    // Synchronisation exclusive des gerants.
    // [] permet de retirer tous les gerants.

    if (managers !== undefined) {
        try {
            await UserStoreDAL.syncManagers(
                storeId,
                managers,
                context.userId
            );

        } catch (err) {
            if (!hasStoreChanges) {
                throw err;
            }

            console.error(
                '[BOUTIQUE] Synchronisation après modification échouée.',
                {
                    storeId,

                    sqlNumber:
                        err.sqlNumber ??
                        err.number ??
                        null
                }
            );

            return res.status(409).json({
                success: false,

                partialSuccess: true,

                storeUpdated: true,

                managersSynchronized: false,

                message:
                    'Les informations ont été modifiées, mais les gérants n’ont pas pu être synchronisés.',

                data: mapStore(
                    updated,
                    [],
                    false
                )
            });
        }
    }

    let responseData;

    try {
        responseData = await mapStoreWithManagers(
            updated,
            context
        );

    } catch (err) {
        console.error(
            '[BOUTIQUE] Lecture des gérants après modification échouée.',
            { storeId }
        );

        return res.json({
            success: true,

            warning:
                'Opération effectuée, mais la liste des gérants est temporairement indisponible.',

            data: mapStore(updated, [], false)
        });
    }

    return res.json({
        success: true,

        message: 'Boutique modifiée avec succès.',

        data: responseData
    });
});

// =====================================================
// 10. DESACTIVATION LOGIQUE
// =====================================================

exports.remove = asyncHandler(async (req, res) => {
    requireAllowedRole(req, 'ADMIN');

    const context = getContext(req);

    const storeId = requirePositiveInt(
        req.params.id,
        'storeId'
    );

    const result = await StoreDAL.deactivate(
        storeId,
        context.companyId,
        context.userId
    );

    const updated = await findCompanyStore(
        storeId,
        context
    );

    if (isStoreActive(updated)) {
        throw createError(
            'La désactivation de la boutique n’a pas été confirmée.',
            500
        );
    }

    return res.json({
        success: true,

        message:
            result.message ||
            'Boutique désactivée. Toutes ses données sont conservées.',

        btModified: result.btModified,

        data: mapStore(updated, [], false)
    });
});

// =====================================================
// 11. ANCIENNE SYNCHRONISATION DES CODES
// =====================================================

exports.syncCodes = asyncHandler(async (req, res) => {
    requireAllowedRole(req, 'ADMIN');

    getContext(req);

    return res.status(501).json({
        success: false,

        message:
            'La synchronisation automatique des codes boutique n’est pas disponible dans cette version.'
    });
});
