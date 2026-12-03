/**
 * @file EntrepriseEditModal.js
 * @description Modal de modification des informations administratives d'une entreprise.
 * Réservé au SUPER_ADMIN. Exclusivement React-Bootstrap.
 */

import React, { useEffect, useState } from 'react';
import {
  Modal,
  Button,
  Spinner,
  Alert,
  Form,
  InputGroup
} from 'react-bootstrap';
import { companyAPI } from '../services/api';

const MAX_LENGTHS = {
  vcCompanyName: 60,
  vcRccm: 50,
  vcNumeroTelephone: 20,
  vcEmail: 100,
  vcAddress: 150,
  vcLogoUrl: 255
};

function EntrepriseEditModal({
  companyId,
  initialData,
  onSave,
  onHide
}) {
  const [data, setData] = useState({
    vcCompanyName: '',
    vcRccm: '',
    vcNumeroTelephone: '',
    vcEmail: '',
    vcAddress: '',
    vcLogoUrl: '',
    vcCurrency: ''
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (initialData) {
      setData({
        vcCompanyName: initialData.vcCompanyName ?? '',
        vcRccm: initialData.vcRccm ?? '',
        vcNumeroTelephone: initialData.vcPhoneNumber ?? '',
        vcEmail: initialData.vcEmail ?? '',
        vcAddress: initialData.vcAddress ?? '',
        vcLogoUrl: initialData.vcLogoUrl ?? '',
        vcCurrency: initialData.vcCurrency ?? ''
      });
      setErrors({});
      setServerError(null);
    }
  }, [initialData]);

  const validate = () => {
    const newErrors = {};

    if (!data.vcCompanyName.trim()) {
      newErrors.vcCompanyName = 'Le nom de l\'entreprise est requis.';
    } else if (data.vcCompanyName.length > MAX_LENGTHS.vcCompanyName) {
      newErrors.vcCompanyName = `Max ${MAX_LENGTHS.vcCompanyName} caractères.`;
    }

    if (!data.vcRccm.trim()) {
      newErrors.vcRccm = 'Le RCCM est requis.';
    } else if (data.vcRccm.length > MAX_LENGTHS.vcRccm) {
      newErrors.vcRccm = `Max ${MAX_LENGTHS.vcRccm} caractères.`;
    }

    if (!data.vcEmail.trim()) {
      newErrors.vcEmail = 'L\'email est requis.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.vcEmail)) {
      newErrors.vcEmail = 'Adresse email invalide.';
    } else if (data.vcEmail.length > MAX_LENGTHS.vcEmail) {
      newErrors.vcEmail = `Max ${MAX_LENGTHS.vcEmail} caractères.`;
    }

    if (data.vcNumeroTelephone && data.vcNumeroTelephone.length > MAX_LENGTHS.vcNumeroTelephone) {
      newErrors.vcNumeroTelephone = `Max ${MAX_LENGTHS.vcNumeroTelephone} caractères.`;
    }

    if (data.vcAddress && data.vcAddress.length > MAX_LENGTHS.vcAddress) {
      newErrors.vcAddress = `Max ${MAX_LENGTHS.vcAddress} caractères.`;
    }

    if (data.vcLogoUrl && data.vcLogoUrl.length > MAX_LENGTHS.vcLogoUrl) {
      newErrors.vcLogoUrl = `Max ${MAX_LENGTHS.vcLogoUrl} caractères.`;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    setServerError(null);

    try {
      setLoading(true);
      await companyAPI.update(companyId, {
        vcNomEntreprise: data.vcCompanyName.trim() || null,
        vcRccm: data.vcRccm.trim() || null,
        vcNumeroTelephone: data.vcNumeroTelephone.trim() || null,
        vcEmail: data.vcEmail.trim() || null,
        vcAddress: data.vcAddress.trim() || null,
        vcLogoUrl: data.vcLogoUrl.trim() || null
      });
      setLoading(false);
      setSubmitting(false);
      if (onSave) onSave();
    } catch (err) {
      setLoading(false);
      setSubmitting(false);
      setServerError(
        err?.response?.data?.message ||
        err?.message ||
        'Erreur lors de la modification.'
      );
    }
  };

  const handleChange = (field, value) => {
    setData(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => { const n = { ...prev }; delete n[field]; return n; });
    }
    setServerError(null);
  };

  return (
    <Modal
      show={companyId != null}
      onHide={onHide}
      centered
      size="lg"
      aria-labelledby="eem-title"
    >
      <Modal.Header closeButton>
        <Modal.Title id="eem-title">
          Modifier les informations de l'entreprise
        </Modal.Title>
      </Modal.Header>

      <Modal.Body>
        {loading && (
          <div className="text-center py-4">
            <Spinner animation="border" variant="primary" />
            <p className="mt-3 mb-0">Enregistrement en cours...</p>
          </div>
        )}

        {!loading && !submitting && (
          <>
            {serverError && (
              <Alert variant="danger" className="mb-3">
                {serverError}
              </Alert>
            )}

            <form onSubmit={handleSave}>
              <Form.Group className="mb-3">
                <Form.Label>Nom de l'entreprise</Form.Label>
                <InputGroup>
                  <InputGroup.Text><iconify-icon icon="solar:building-bold-duotone" /></InputGroup.Text>
                  <Form.Control
                    type="text"
                    name="vcCompanyName"
                    value={data.vcCompanyName}
                    onChange={e => handleChange('vcCompanyName', e.target.value)}
                    isInvalid={!!errors.vcCompanyName}
                    maxLength={MAX_LENGTHS.vcCompanyName}
                    placeholder="Nom de l'entreprise"
                  />
                </InputGroup>
                {errors.vcCompanyName && (
                  <Form.Text className="text-danger small">{errors.vcCompanyName}</Form.Text>
                )}
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>RCCM</Form.Label>
                <InputGroup>
                  <InputGroup.Text><iconify-icon icon="solar:id-bold-duotone" /></InputGroup.Text>
                  <Form.Control
                    type="text"
                    name="vcRccm"
                    value={data.vcRccm}
                    onChange={e => handleChange('vcRccm', e.target.value)}
                    isInvalid={!!errors.vcRccm}
                    maxLength={MAX_LENGTHS.vcRccm}
                    placeholder="Numéro RCCM"
                  />
                </InputGroup>
                {errors.vcRccm && (
                  <Form.Text className="text-danger small">{errors.vcRccm}</Form.Text>
                )}
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>Email</Form.Label>
                <InputGroup>
                  <InputGroup.Text><iconify-icon icon="solar:mail-bold-duotone" /></InputGroup.Text>
                  <Form.Control
                    type="email"
                    name="vcEmail"
                    value={data.vcEmail}
                    onChange={e => handleChange('vcEmail', e.target.value)}
                    isInvalid={!!errors.vcEmail}
                    maxLength={MAX_LENGTHS.vcEmail}
                    placeholder="email@entreprise.com"
                  />
                </InputGroup>
                {errors.vcEmail && (
                  <Form.Text className="text-danger small">{errors.vcEmail}</Form.Text>
                )}
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>Téléphone</Form.Label>
                <InputGroup>
                  <InputGroup.Text><iconify-icon icon="solar:phone-bold-duotone" /></InputGroup.Text>
                  <Form.Control
                    type="tel"
                    name="vcNumeroTelephone"
                    value={data.vcNumeroTelephone}
                    onChange={e => handleChange('vcNumeroTelephone', e.target.value)}
                    isInvalid={!!errors.vcNumeroTelephone}
                    maxLength={MAX_LENGTHS.vcNumeroTelephone}
                    placeholder="+243 XXX XX XX XX"
                  />
                </InputGroup>
                {errors.vcNumeroTelephone && (
                  <Form.Text className="text-danger small">{errors.vcNumeroTelephone}</Form.Text>
                )}
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>Adresse</Form.Label>
                <InputGroup>
                  <InputGroup.Text><iconify-icon icon="solar:map-pin-bold-duotone" /></InputGroup.Text>
                  <Form.Control
                    type="text"
                    name="vcAddress"
                    value={data.vcAddress}
                    onChange={e => handleChange('vcAddress', e.target.value)}
                    isInvalid={!!errors.vcAddress}
                    maxLength={MAX_LENGTHS.vcAddress}
                    placeholder="Adresse de l'entreprise"
                  />
                </InputGroup>
                {errors.vcAddress && (
                  <Form.Text className="text-danger small">{errors.vcAddress}</Form.Text>
                )}
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>Logo (URL)</Form.Label>
                <InputGroup>
                  <InputGroup.Text><iconify-icon icon="solar:image-bold-duotone" /></InputGroup.Text>
                  <Form.Control
                    type="url"
                    name="vcLogoUrl"
                    value={data.vcLogoUrl}
                    onChange={e => handleChange('vcLogoUrl', e.target.value)}
                    isInvalid={!!errors.vcLogoUrl}
                    maxLength={MAX_LENGTHS.vcLogoUrl}
                    placeholder="https://exemple.com/logo.png"
                  />
                </InputGroup>
                {errors.vcLogoUrl && (
                  <Form.Text className="text-danger small">{errors.vcLogoUrl}</Form.Text>
                )}
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>Devise</Form.Label>
                <InputGroup>
                  <InputGroup.Text><iconify-icon icon="solar:coin-bold-duotone" /></InputGroup.Text>
                  <Form.Control
                    type="text"
                    name="vcCurrency"
                    value={data.vcCurrency || ''}
                    onChange={e => handleChange('vcCurrency', e.target.value)}
                    maxLength={10}
                    placeholder="USD"
                  />
                </InputGroup>
                <Form.Text className="text-muted small">
                  La devise est affichée à titre informatif.
                </Form.Text>
              </Form.Group>
            </form>
          </>
        )}
      </Modal.Body>

      <Modal.Footer>
        {!loading && !submitting && (
          <>
            <Button variant="secondary" onClick={onHide}>
              Annuler
            </Button>
            <Button
              variant="primary"
              onClick={handleSave}
              disabled={submitting}
            >
              {submitting ? (
                <Spinner animation="border" size="sm" className="me-2" />
              ) : (
                <iconify-icon icon="solar:save-bold-duotone" className="me-2" />
              )}
              {submitting ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </>
        )}
      </Modal.Footer>
    </Modal>
  );
}

export default EntrepriseEditModal;