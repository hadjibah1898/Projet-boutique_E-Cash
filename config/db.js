/**
 * @file db.js
 * @description Configuration de la connexion SQL Server.
 * @database GestionsBoutiquesV3
 *
 * Accès exclusivement via procédures stockées.
 */

require('dotenv').config();

const sql = require('mssql');

const DATABASE_NAME = 'GestionsBoutiquesV3';

const IS_PRODUCTION =
    process.env.NODE_ENV === 'production';

/* =====================================================
   1. VALIDATION DE LA CONFIGURATION
   ===================================================== */

function requireEnv(name) {
    const value = process.env[name];

    if (typeof value !== 'string' || !value.trim()) {
        throw new Error(
            `La variable ${name} est obligatoire.`
        );
    }

    return value;
}

function parseInteger(value, name, min, max) {
    if (!/^[0-9]+$/.test(String(value))) {
        throw new Error(
            `La variable ${name} est invalide.`
        );
    }

    const number = Number(value);

    if (
        !Number.isInteger(number) ||
        number < min ||
        number > max
    ) {
        throw new Error(
            `La variable ${name} doit être comprise entre ${min} et ${max}.`
        );
    }

    return number;
}

function parseBoolean(value, name) {
    const normalized = String(value)
        .trim()
        .toLowerCase();

    if (normalized === 'true') {
        return true;
    }

    if (normalized === 'false') {
        return false;
    }

    throw new Error(
        `La variable ${name} doit contenir true ou false.`
    );
}

/* =====================================================
   2. PROTECTION DE LA BASE DE DONNEES
   ===================================================== */

const configuredDatabase =
    requireEnv('DB_DATABASE').trim();

if (configuredDatabase !== DATABASE_NAME) {
    throw new Error(
        `Connexion SQL interdite : seule la base ${DATABASE_NAME} est autorisée.`
    );
}

/* =====================================================
   3. CONFIGURATION DU SERVEUR SQL
   ===================================================== */

const dbUser = requireEnv('DB_USER');

const dbPassword = requireEnv('DB_PASSWORD');

const dbServer = (
    process.env.DB_SERVER || 'localhost'
).trim();

const dbInstance = (
    process.env.DB_INSTANCE || ''
).trim();

if (!dbServer) {
    throw new Error(
        'DB_SERVER est invalide.'
    );
}

if (dbServer.includes('\\')) {
    throw new Error(
        'Utilisez DB_SERVER pour le serveur et DB_INSTANCE pour le nom de l’instance.'
    );
}

if (
    dbInstance &&
    process.env.DB_PORT?.trim()
) {
    throw new Error(
        'DB_PORT et DB_INSTANCE ne doivent pas être configurés simultanément.'
    );
}

/* =====================================================
   4. CONFIGURATION DE LA SECURITE
   ===================================================== */

const encrypt = parseBoolean(
    process.env.DB_ENCRYPT ??
    (IS_PRODUCTION ? 'true' : 'false'),
    'DB_ENCRYPT'
);

const trustServerCertificate = parseBoolean(
    process.env.DB_TRUST_SERVER_CERT ??
    (IS_PRODUCTION ? 'false' : 'true'),
    'DB_TRUST_SERVER_CERT'
);

if (IS_PRODUCTION) {
    if (!encrypt) {
        throw new Error(
            'Le chiffrement SQL Server est obligatoire en production.'
        );
    }

    if (trustServerCertificate) {
        throw new Error(
            'La validation du certificat SQL Server est obligatoire en production.'
        );
    }
}

/* =====================================================
   5. CONFIGURATION DU POOL DE CONNEXIONS
   ===================================================== */

const config = {
    user: dbUser,

    password: dbPassword,

    server: dbServer,

    database: DATABASE_NAME,

    connectionTimeout: 15000,

    requestTimeout: 30000,

    options: {
        encrypt,
        trustServerCertificate
    },

    pool: {
        max: parseInteger(
            process.env.DB_POOL_MAX || '10',
            'DB_POOL_MAX',
            1,
            100
        ),

        min: 0,

        idleTimeoutMillis: 30000
    }
};

/* =====================================================
   6. PORT OU INSTANCE SQL SERVER
   ===================================================== */

if (dbInstance) {
    config.options.instanceName = dbInstance;
} else {
    config.port = parseInteger(
        process.env.DB_PORT || '1433',
        'DB_PORT',
        1,
        65535
    );
}

/* =====================================================
   7. CREATION DU POOL UNIQUE
   ===================================================== */

const pool = new sql.ConnectionPool(config);

/*
 * Journalisation sécurisée des erreurs du pool.
 * Aucune information sensible ne doit être affichée.
 */

pool.on('error', err => {
    console.error(
        '[DB] Erreur du pool SQL Server.',
        {
            code: err?.code || null,
            number: err?.number || null,
            name: err?.name || 'Error'
        }
    );
});

/* =====================================================
   8. CONNEXION ET VERIFICATION DE LA BASE

   Aucun SQL direct.
   Utilisation exclusive de la procédure stockée :
   dbo.uspVerifierBaseApplication
   ===================================================== */

const poolPromise = pool
    .connect()

    .then(async connectedPool => {
        try {
            const result = await connectedPool
                .request()
                .execute(
                    'dbo.uspVerifierBaseApplication'
                );

            const actualDatabase =
                result.recordset?.[0]?.vcNomBase;

            if (actualDatabase !== DATABASE_NAME) {
                throw new Error(
                    'La base SQL Server réellement utilisée est interdite.'
                );
            }

            console.log(
                '[DB] Connexion SQL Server réussie.'
            );

            console.log(
                '[DB] Base vérifiée :',
                actualDatabase
            );

            return connectedPool;

        } catch (err) {
            try {
                await connectedPool.close();
            } catch {
                console.error(
                    '[DB] Impossible de fermer le pool SQL Server.'
                );
            }

            throw err;
        }
    })

    .catch(err => {
        console.error(
            '[DB] Échec de connexion ou de vérification SQL Server.',
            {
                code: err?.code || null,
                number: err?.number || null,
                name: err?.name || 'Error'
            }
        );

        throw err;
    });

/*
 * Empêche une rejection non gérée.
 * L'erreur reste accessible aux appelants.
 */

poolPromise.catch(() => {});

/* =====================================================
   9. EXPORTATION
   ===================================================== */

module.exports = {
    sql,
    poolPromise,
    config
};