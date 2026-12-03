
/**
 * @file mailer.js
 * @description Configuration centralisée de Nodemailer.
 * Serveur de messagerie : Gmail.
 * @module Config/Mailer
 */

'use strict';

const nodemailer = require('nodemailer');

let transporter = null;

/**
 * Initialise et retourne le transporteur SMTP.
 */
function getTransporter() {

    if (transporter) {
        return transporter;
    }

    const host =
        process.env.SMTP_HOST || 'smtp.gmail.com';

    const port =
        Number(process.env.SMTP_PORT || 465);

    const user = process.env.EMAIL_USER;

    const pass = process.env.EMAIL_PASS
        ?.replace(/\s+/g, '');

    if (!user || !pass) {
        throw new Error(
            'EMAIL_USER et EMAIL_PASS doivent être configurés.'
        );
    }

    if (
        !Number.isInteger(port) ||
        port <= 0 ||
        port > 65535
    ) {
        throw new Error('Le port SMTP est invalide.');
    }

    transporter = nodemailer.createTransport({

        host,

        port,

        secure: port === 465,

        requireTLS: port !== 465,

        auth: {
            user,
            pass
        },

        tls: {
            rejectUnauthorized: true
        },

        pool: true,

        maxConnections: 3,

        maxMessages: 100,

        connectionTimeout: 10000,

        greetingTimeout: 10000,

        socketTimeout: 30000
    });

    return transporter;
}

/**
 * Retourne l'identité de l'expéditeur.
 */
function getSender() {

    const address = process.env.EMAIL_USER;

    if (!address) {
        throw new Error(
            'EMAIL_USER doit être configuré.'
        );
    }

    return {
        name:
            process.env.MAIL_FROM_NAME ||
            'Gestion de Boutique',

        address
    };
}

/**
 * Vérifie la connexion au serveur de messagerie.
 */
async function verifyConnection() {

    const mailer = getTransporter();

    await mailer.verify();

    return true;
}

/**
 * Ferme les connexions SMTP.
 */
function closeConnection() {

    if (transporter) {
        transporter.close();
        transporter = null;
    }
}

module.exports = {
    getTransporter,
    getSender,
    verifyConnection,
    closeConnection
};
