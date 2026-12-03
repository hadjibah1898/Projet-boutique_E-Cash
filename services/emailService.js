
/**
 * @file emailService.js
 * @description Service centralisé d'envoi des emails.
 * Utilisable par tous les modules de l'application.
 * @module Services/Email
 */

'use strict';

const {
    getTransporter,
    getSender,
    verifyConnection
} = require('../config/mailer');

class EmailService {

    /* =================================================
       FONCTIONS UTILITAIRES
       ================================================= */

    static _isValidEmail(email) {

        return (
            typeof email === 'string' &&
            email.length <= 254 &&
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        );
    }

    static _escapeHtml(value) {

        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /* =================================================
       1. ENVOI GENERIQUE D'UN EMAIL
       ================================================= */

    static async sendEmail({
        to,
        subject,
        text,
        html
    } = {}) {

        if (!EmailService._isValidEmail(to)) {
            throw new Error(
                'L’adresse email du destinataire est invalide.'
            );
        }

        if (
            typeof subject !== 'string' ||
            !subject.trim() ||
            /[\r\n]/.test(subject)
        ) {
            throw new Error(
                'L’objet du message est invalide.'
            );
        }

        if (!text && !html) {
            throw new Error(
                'Le contenu du message est obligatoire.'
            );
        }

        const transporter = getTransporter();

        const result = await transporter.sendMail({

            from: getSender(),

            to,

            subject: subject.trim(),

            text,

            html,

            disableFileAccess: true,

            disableUrlAccess: true
        });

        return {
            success:
                Array.isArray(result.accepted) &&
                result.accepted.length > 0,

            messageId: result.messageId
        };
    }

    /* =================================================
       2. MODELE HTML COMMUN
       ================================================= */

    static _buildTemplate({
        title,
        message,
        recipientName,
        actionUrl,
        actionLabel
    }) {

        const safeTitle =
            EmailService._escapeHtml(title);

        const safeName =
            EmailService._escapeHtml(
                recipientName || ''
            );

        const safeMessage =
            EmailService._escapeHtml(message)
                .replace(/\r?\n/g, '<br>');

        const appName =
            EmailService._escapeHtml(
                process.env.MAIL_FROM_NAME ||
                'Gestion de Boutique'
            );

        let button = '';

        if (actionUrl && actionLabel) {

            const url = new URL(actionUrl);

            if (
                !['http:', 'https:']
                    .includes(url.protocol)
            ) {
                throw new Error(
                    'Le lien de notification est invalide.'
                );
            }

            if (
                process.env.NODE_ENV === 'production' &&
                url.protocol !== 'https:'
            ) {
                throw new Error(
                    'HTTPS est obligatoire en production.'
                );
            }

            const safeUrl =
                EmailService._escapeHtml(url.href);

            const safeLabel =
                EmailService._escapeHtml(actionLabel);

            button = `
                <div style="margin:30px 0;text-align:center;">
                    <a href="${safeUrl}"
                       style="
                           background:#2563eb;
                           color:#ffffff;
                           padding:14px 24px;
                           border-radius:6px;
                           text-decoration:none;
                           display:inline-block;
                           font-weight:bold;
                       ">
                        ${safeLabel}
                    </a>
                </div>
            `;
        }

        return `
            <!DOCTYPE html>
            <html lang="fr">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport"
                      content="width=device-width, initial-scale=1.0">
                <title>${safeTitle}</title>
            </head>

            <body style="
                margin:0;
                padding:20px;
                background:#f3f4f6;
                font-family:Arial,sans-serif;
                color:#1f2937;
            ">

                <div style="
                    max-width:600px;
                    margin:auto;
                    background:#ffffff;
                    border-radius:10px;
                    overflow:hidden;
                ">

                    <div style="
                        background:#1e3a8a;
                        color:#ffffff;
                        padding:25px;
                        text-align:center;
                    ">
                        <h2 style="margin:0;">
                            ${appName}
                        </h2>
                    </div>

                    <div style="padding:30px;">

                        <h2 style="color:#1e3a8a;">
                            ${safeTitle}
                        </h2>

                        <p>
                            Bonjour${safeName ? ' ' + safeName : ''},
                        </p>

                        <p style="line-height:1.8;">
                            ${safeMessage}
                        </p>

                        ${button}

                        <p>
                            Cordialement,<br>
                            L'équipe ${appName}.
                        </p>

                    </div>

                    <div style="
                        background:#f9fafb;
                        padding:20px;
                        text-align:center;
                        font-size:12px;
                        color:#6b7280;
                    ">
                        Ce message a été envoyé automatiquement.
                        <br>
                        Merci de ne pas y répondre directement.
                        <br><br>
                        © ${new Date().getFullYear()} ${appName}
                    </div>

                </div>

            </body>
            </html>
        `;
    }

    /* =================================================
       3. NOTIFICATION GENERIQUE
       ================================================= */

    static async sendNotification({
        to,
        recipientName,
        subject,
        message,
        actionUrl = null,
        actionLabel = null
    } = {}) {

        if (
            typeof message !== 'string' ||
            !message.trim()
        ) {
            throw new Error(
                'Le message de notification est obligatoire.'
            );
        }

        const html = EmailService._buildTemplate({

            title: subject,

            message,

            recipientName,

            actionUrl,

            actionLabel
        });

        const text = [
            `Bonjour ${recipientName || ''},`,
            '',
            message,
            '',
            actionUrl || '',
            '',
            "Cordialement,",
            "L'équipe Gestion de Boutique."
        ].join('\n');

        return EmailService.sendEmail({
            to,
            subject,
            text,
            html
        });
    }

    /* =================================================
       4. RECUPERATION DU MOT DE PASSE
       ================================================= */

    static async sendPasswordReset({
        to,
        recipientName,
        token
    } = {}) {

        if (typeof token !== 'string' || !token) {
            throw new Error(
                'Le jeton de récupération est obligatoire.'
            );
        }

        const frontendUrl =
            process.env.FRONTEND_URL;

        if (!frontendUrl) {
            throw new Error(
                'FRONTEND_URL doit être configuré.'
            );
        }

        const baseUrl = new URL(frontendUrl);

        if (
            !['http:', 'https:']
                .includes(baseUrl.protocol) ||
            baseUrl.username ||
            baseUrl.password ||
            baseUrl.search ||
            baseUrl.hash
        ) {
            throw new Error(
                'FRONTEND_URL est invalide.'
            );
        }

        const resetUrl =
            frontendUrl.replace(/\/+$/, '') +
            '/reset-password/' +
            encodeURIComponent(token);

        return EmailService.sendNotification({

            to,

            recipientName,

            subject:
                'Réinitialisation de votre mot de passe',

            message:
                'Une demande de réinitialisation de votre mot de passe a été effectuée.\n\n' +
                'Cliquez sur le bouton ci-dessous pour définir un nouveau mot de passe.\n\n' +
                'Ce lien est valable pendant 15 minutes.\n\n' +
                'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.',

            actionUrl: resetUrl,

            actionLabel:
                'Réinitialiser mon mot de passe'
        });
    }

    /* =================================================
       5. CONFIRMATION D'INSCRIPTION
       ================================================= */

    static async sendRegistrationReceived({
        to,
        recipientName,
        companyName
    } = {}) {

        return EmailService.sendNotification({

            to,

            recipientName,

            subject:
                'Confirmation de votre demande d’inscription',

            message:
                `Votre demande d’inscription pour l’entreprise ${companyName} a bien été reçue.\n\n` +
                'Elle est actuellement en attente de validation par un administrateur de la plateforme.\n\n' +
                'Vous recevrez une notification dès que votre demande aura été traitée.'
        });
    }

    /* =================================================
       6. APPROBATION D'UNE INSCRIPTION
       ================================================= */

    static async sendRegistrationApproved({
        to,
        recipientName,
        companyName
    } = {}) {

        return EmailService.sendNotification({

            to,

            recipientName,

            subject:
                'Votre inscription a été approuvée',

            message:
                `Votre demande d’inscription pour l’entreprise ${companyName} a été approuvée.\n\n` +
                'Votre compte administrateur est désormais actif.\n\n' +
                'Vous pouvez vous connecter avec les identifiants définis lors de votre inscription.'
        });
    }

    /* =================================================
       7. REJET D'UNE INSCRIPTION
       ================================================= */

    static async sendRegistrationRejected({
        to,
        recipientName,
        companyName,
        reason
    } = {}) {

        return EmailService.sendNotification({

            to,

            recipientName,

            subject:
                'Décision concernant votre inscription',

            message:
                `Votre demande d’inscription pour l’entreprise ${companyName} n’a pas été approuvée.\n\n` +
                `Motif : ${reason || 'Non précisé'}.\n\n` +
                'Veuillez contacter l’administration pour obtenir davantage d’informations.'
        });
    }

    /* =================================================
       8. CREATION D'UN COMPTE UTILISATEUR
       ================================================= */

    static async sendAccountCreated({
        to,
        recipientName,
        companyName,
        roleName
    } = {}) {

        return EmailService.sendNotification({

            to,

            recipientName,

            subject:
                'Bienvenue sur Gestion de Boutique',

            message:
                `Un compte ${roleName} a été créé pour vous au sein de l’entreprise ${companyName}.\n\n` +
                'Votre compte est désormais disponible.\n\n' +
                'Vous pouvez vous connecter avec les identifiants communiqués de manière sécurisée par votre administrateur.'
        });
    }

    /* =================================================
       9. ACTIVATION / DESACTIVATION
       ================================================= */

    static async sendAccountStatusChanged({
        to,
        recipientName,
        isActive
    } = {}) {

        if (typeof isActive !== 'boolean') {
            throw new Error(
                'Le statut du compte est invalide.'
            );
        }

        return EmailService.sendNotification({

            to,

            recipientName,

            subject: isActive
                ? 'Votre compte a été activé'
                : 'Votre compte a été désactivé',

            message: isActive
                ? 'Votre compte est désormais actif. Vous pouvez accéder à votre espace.'
                : 'Votre compte a été désactivé. Veuillez contacter votre administrateur pour davantage d’informations.'
        });
    }

    /* =================================================
       10. MODIFICATION DU MOT DE PASSE
       ================================================= */

    static async sendPasswordChanged({
        to,
        recipientName
    } = {}) {

        return EmailService.sendNotification({

            to,

            recipientName,

            subject:
                'Modification de votre mot de passe',

            message:
                'Le mot de passe de votre compte a été modifié avec succès.\n\n' +
                'Si vous n’êtes pas à l’origine de cette modification, contactez immédiatement votre administrateur.'
        });
    }

    /* =================================================
       11. TEST DE CONNEXION SMTP
       ================================================= */

    static async verifyConnection() {

        return verifyConnection();
    }
}

module.exports = EmailService;
