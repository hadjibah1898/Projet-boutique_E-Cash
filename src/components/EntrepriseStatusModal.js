
/**
 * @file EntrepriseStatusModal.js
 * @description Modal de confirmation pour
 * l'activation/désactivation d'une entreprise.
 * Réservé au SUPER_ADMIN.
 * Exclusivement React-Bootstrap.
 */

import React, { useState, useEffect, useRef } from 'react';

import {
  Modal,
  Button,
  Spinner,
  Alert,
  Card,
  CardBody,
  CardTitle,
  CardText
} from 'react-bootstrap';

import { companyAPI } from '../services/api';

function EntrepriseStatusModal({
  companyId,
  companyName,
  isActive,
  onConfirm,
  onHide
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const submittingRef = useRef(false);

  // Vérification du statut actuel
  const validStatus = typeof isActive === 'boolean';

  // Nouveau statut à transmettre à l'API
  const targetStatus = validStatus ? !isActive : null;

  // Déterminer l'action à effectuer
  const isDeactivation = targetStatus === false;

  const actionVerb = isDeactivation
    ? 'désactiver'
    : 'réactiver';

  const actionNoun = isDeactivation
    ? 'désactivation'
    : 'réactivation';

  const btnVariant = isDeactivation
    ? 'danger'
    : 'success';

  const btnIcon = isDeactivation
    ? 'solar:pause-bold-duotone'
    : 'solar:play-bold-duotone';

  // Réinitialiser les erreurs à chaque ouverture
  useEffect(() => {
    setError(null);
  }, [companyId, isActive]);

  // Confirmation de l'opération
  const handleConfirm = async () => {

    if (
      companyId == null ||
      !validStatus ||
      submittingRef.current
    ) {
      return;
    }

    submittingRef.current = true;

    setLoading(true);
    setError(null);

    try {

      await companyAPI.setActive(
        companyId,
        targetStatus
      );

    } catch (err) {

      setError(
        err?.response?.data?.message ||
        err?.message ||
        'Erreur lors de la modification du statut.'
      );

      return;

    } finally {

      setLoading(false);
      submittingRef.current = false;

    }

    if (onConfirm) {
      onConfirm();
    }
  };

  // Empêcher la fermeture pendant le traitement
  const handleHide = () => {
    if (!submittingRef.current && onHide) {
      onHide();
    }
  };

  return (
    <Modal
      show={companyId != null}
      onHide={handleHide}
      centered
      backdrop={loading ? 'static' : true}
      keyboard={!loading}
      aria-labelledby="estm-title"
    >

      {/* EN-TÊTE */}

      <Modal.Header closeButton={!loading}>

        <Modal.Title id="estm-title">

          {!validStatus
            ? "Modifier le statut de l'entreprise"
            : isDeactivation
              ? "Désactiver l'entreprise"
              : "Réactiver l'entreprise"}

        </Modal.Title>

      </Modal.Header>

      {/* CONTENU */}

      <Modal.Body>

        {error && (
          <Alert variant="danger" className="mb-3">
            {error}
          </Alert>
        )}

        {!validStatus ? (

          <Alert variant="warning" className="mb-0">
            Le statut actuel de cette entreprise est
            inconnu. Actualisez la liste avant de
            continuer.
          </Alert>

        ) : (

          <Card
            className={`border-0 shadow-sm ${
              isDeactivation
                ? 'bg-danger-subtle'
                : 'bg-success-subtle'
            }`}
          >

            <CardBody className="p-3">

              <CardTitle className="fw-bold mb-2">

                Confirmer la {actionNoun} de
                « {companyName} » ?

              </CardTitle>

              <CardText className="text-body-secondary small mb-3">

                {isDeactivation
                  ? "Cette entreprise sera désactivée. Elle restera visible dans le parc mais ne pourra plus être utilisée pour les opérations courantes jusqu'à sa réactivation. Aucune donnée ne sera supprimée."
                  : "Cette entreprise sera réactivée. Elle redeviendra accessible pour les opérations courantes."}

              </CardText>

            </CardBody>

          </Card>

        )}

        {loading && (
          <div className="text-center mt-3">

            <Spinner
              animation="border"
              variant={btnVariant}
              size="sm"
              className="me-2"
            />

            <span className="text-muted">
              Traitement en cours...
            </span>

          </div>
        )}

      </Modal.Body>

      {/* BOUTONS */}

      <Modal.Footer>

        <Button
          variant="secondary"
          onClick={handleHide}
          disabled={loading}
        >
          Annuler
        </Button>

        <Button
          variant={btnVariant}
          onClick={handleConfirm}
          disabled={loading || !validStatus}
        >

          {loading ? (

            <Spinner
              animation="border"
              size="sm"
              className="me-2"
            />

          ) : (

            <iconify-icon
              icon={btnIcon}
              className="me-2"
            />

          )}

          {loading
            ? `${actionVerb === 'désactiver'
                ? 'Désactivation'
                : 'Réactivation'} en cours…`
            : `Confirmer la ${actionNoun}`}

        </Button>

      </Modal.Footer>

    </Modal>
  );
}

export default EntrepriseStatusModal;
