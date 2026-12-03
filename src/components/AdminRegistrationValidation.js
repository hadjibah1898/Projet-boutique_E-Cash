import React, { useState, useEffect, useCallback } from 'react';
import {
    Container,
    Row,
    Col,
    Card,
    Button,
    Table,
    Spinner,
    Alert,
    Badge,
    Modal,
    Form,
    InputGroup
} from 'react-bootstrap';

import { authAPI } from '../services/api';

const normalizeRegistration = (reg) => ({
    registrationRequestId:
        reg.registrationRequestId ?? reg.inscriptionId,

    userId:
        reg.userId ?? reg.utilisateurId,

    vcLastName:
        reg.vcLastName ?? reg.vcNom ?? '',

    vcFirstName:
        reg.vcFirstName ?? reg.vcPrenom ?? '',

    vcEmail:
        reg.vcEmail ?? '',

    vcPhoneNumber:
        reg.vcPhoneNumber ?? reg.vcTelephone ?? '',

    vcCompanyName:
        reg.vcCompanyName ??
        reg.vcNomEntreprise ??
        reg.vcNomEntrepriseDemandee ??
        '',

    dtRequestedAt:
        reg.dtRequestedAt ?? reg.dtCreation,

    vcStatus:
        reg.vcStatus ?? reg.vcCodeStatut ?? 'PENDING'
});

const extractRegistrations = (response) => {
    const candidates = [
        response,
        response?.data,
        response?.data?.data
    ];

    const rows = candidates.find(Array.isArray);

    if (!rows) {
        throw new Error(
            "Format de réponse des inscriptions invalide."
        );
    }

    return rows.map(normalizeRegistration);
};

const formatDate = (value) => {
    if (!value) return '—';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return '—';

    return date.toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
};

const AdminRegistrationValidation = () => {
    const [registrations, setRegistrations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [search, setSearch] = useState('');

    const [processingId, setProcessingId] = useState(null);

    const [selectedRegistration, setSelectedRegistration] =
        useState(null);

    const [showApproveModal, setShowApproveModal] =
        useState(false);

    const [showRejectModal, setShowRejectModal] =
        useState(false);

    const [rejectReason, setRejectReason] = useState('');

    const isProcessing = processingId !== null;

    // Chargement des demandes en attente
    const loadRegistrations = useCallback(async () => {
        setLoading(true);
        setError('');

        try {
            const response =
                await authAPI.getPendingAdminRegistrations();

            setRegistrations(
                extractRegistrations(response)
            );

        } catch (err) {
            setError(
                err.response?.data?.message ||
                err.message ||
                'Impossible de charger les demandes.'
            );

        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadRegistrations();
    }, [loadRegistrations]);

    // Recherche
    const filteredRegistrations = registrations.filter(
        (reg) => {
            const value = search.trim().toLowerCase();

            return [
                reg.vcLastName,
                reg.vcFirstName,
                reg.vcEmail,
                reg.vcCompanyName,
                reg.vcPhoneNumber
            ].some((field) =>
                String(field || '')
                    .toLowerCase()
                    .includes(value)
            );
        }
    );

    // Ouverture de la confirmation
    const handleApproveClick = (registration) => {
        setError('');
        setSuccess('');
        setSelectedRegistration(registration);
        setShowApproveModal(true);
    };

    // Ouverture du rejet
    const handleRejectClick = (registration) => {
        setError('');
        setSuccess('');
        setSelectedRegistration(registration);
        setRejectReason('');
        setShowRejectModal(true);
    };

    const closeModals = () => {
        if (isProcessing) return;

        setShowApproveModal(false);
        setShowRejectModal(false);
        setSelectedRegistration(null);
        setRejectReason('');
    };

    // Traitement centralisé de la demande
    const processRegistration = async (isApproved) => {
        if (isProcessing || !selectedRegistration) return;

        const id =
            selectedRegistration.registrationRequestId;

        if (!Number.isInteger(Number(id)) || Number(id) <= 0) {
            setError("Identifiant de la demande invalide.");
            return;
        }

        const reason = rejectReason.trim();

        if (!isApproved && !reason) {
            setError('Le motif du rejet est obligatoire.');
            return;
        }

        if (!isApproved && reason.length > 250) {
            setError(
                'Le motif ne doit pas dépasser 250 caractères.'
            );
            return;
        }

        setProcessingId(id);
        setError('');
        setSuccess('');

        try {
            // Contrat du backend V3
            const payload = {
                isApproved
            };

            if (!isApproved) {
                payload.rejectionReason = reason;
            }

            const response =
                await authAPI.processAdminRegistration(
                    id,
                    payload
                );

            if (
                response?.success === false ||
                response?.data?.success === false
            ) {
                throw new Error(
                    response?.message ||
                    response?.data?.message ||
                    'La demande n’a pas pu être traitée.'
                );
            }

            setRegistrations((previous) =>
                previous.filter(
                    (reg) =>
                        String(reg.registrationRequestId) !==
                        String(id)
                )
            );

            setSuccess(
                isApproved
                    ? "Demande approuvée. L'entreprise a été créée et le compte administrateur activé."
                    : 'La demande a été rejetée avec succès.'
            );

            setShowApproveModal(false);
            setShowRejectModal(false);
            setSelectedRegistration(null);
            setRejectReason('');

            window.dispatchEvent(
                new Event('registrationProcessed')
            );

            await loadRegistrations();

        } catch (err) {
            setError(
                err.response?.data?.message ||
                err.message ||
                'Erreur lors du traitement de la demande.'
            );

        } finally {
            setProcessingId(null);
        }
    };

    return (
        <Container fluid className="py-4 px-3 px-lg-4">

            {/* EN-TÊTE */}
            <Row className="align-items-center g-3 mb-4">
                <Col>
                    <div className="d-flex align-items-center gap-3">

                        <div
                            className="bg-primary bg-opacity-10 text-primary rounded-4 d-flex align-items-center justify-content-center"
                            style={{
                                width: 56,
                                height: 56,
                                flexShrink: 0
                            }}
                        >
                            <iconify-icon
                                icon="solar:user-check-rounded-bold-duotone"
                                style={{ fontSize: 30 }}
                            />
                        </div>

                        <div>
                            <h3 className="fw-bold mb-1">
                                Demandes d'inscription
                            </h3>

                            <p className="text-muted mb-0">
                                Gestion des nouveaux comptes administrateurs
                            </p>
                        </div>
                    </div>
                </Col>

                <Col xs="auto">
                    <Button
                        variant="outline-primary"
                        className="rounded-3"
                        onClick={loadRegistrations}
                        disabled={loading || isProcessing}
                    >
                        {loading ? (
                            <Spinner
                                animation="border"
                                size="sm"
                                className="me-2"
                            />
                        ) : (
                            <iconify-icon
                                icon="solar:refresh-bold"
                                className="me-2 align-middle"
                            />
                        )}

                        Actualiser
                    </Button>
                </Col>
            </Row>

            {/* MESSAGES */}
            {error && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setError('')}
                >
                    {error}
                </Alert>
            )}

            {success && (
                <Alert
                    variant="success"
                    dismissible
                    onClose={() => setSuccess('')}
                >
                    {success}
                </Alert>
            )}

            {/* INDICATEURS */}
            <Row className="g-3 mb-4">
                <Col md={6} xl={4}>
                    <Card className="border-0 shadow-sm rounded-4 h-100">
                        <Card.Body className="p-4">
                            <div className="d-flex align-items-center justify-content-between">
                                <div>
                                    <p className="text-muted mb-2">
                                        Demandes en attente
                                    </p>

                                    <h2 className="fw-bold mb-0">
                                        {registrations.length}
                                    </h2>
                                </div>

                                <div className="bg-warning bg-opacity-10 text-warning rounded-4 p-3">
                                    <iconify-icon
                                        icon="solar:clock-circle-bold-duotone"
                                        style={{ fontSize: 32 }}
                                    />
                                </div>
                            </div>
                        </Card.Body>
                    </Card>
                </Col>

                <Col md={6} xl={4}>
                    <Card className="border-0 shadow-sm rounded-4 h-100">
                        <Card.Body className="p-4">
                            <div className="d-flex align-items-center justify-content-between">
                                <div>
                                    <p className="text-muted mb-2">
                                        Résultats affichés
                                    </p>

                                    <h2 className="fw-bold mb-0">
                                        {filteredRegistrations.length}
                                    </h2>
                                </div>

                                <div className="bg-primary bg-opacity-10 text-primary rounded-4 p-3">
                                    <iconify-icon
                                        icon="solar:document-text-bold-duotone"
                                        style={{ fontSize: 32 }}
                                    />
                                </div>
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
            </Row>

            {/* TABLEAU */}
            <Card className="border-0 shadow-sm rounded-4 overflow-hidden">

                <Card.Header className="bg-white border-bottom p-4">
                    <Row className="align-items-center g-3">

                        <Col md={6}>
                            <h5 className="fw-bold mb-1">
                                Liste des demandes
                            </h5>

                            <small className="text-muted">
                                Consultez et traitez les inscriptions.
                            </small>
                        </Col>

                        <Col md={6}>
                            <InputGroup>
                                <InputGroup.Text className="bg-light border-end-0">
                                    <iconify-icon
                                        icon="solar:magnifer-linear"
                                    />
                                </InputGroup.Text>

                                <Form.Control
                                    className="bg-light border-start-0 shadow-none"
                                    placeholder="Rechercher une entreprise..."
                                    value={search}
                                    onChange={(e) =>
                                        setSearch(e.target.value)
                                    }
                                />
                            </InputGroup>
                        </Col>

                    </Row>
                </Card.Header>

                {loading ? (
                    <Card.Body className="text-center py-5">
                        <Spinner
                            animation="border"
                            variant="primary"
                        />

                        <p className="text-muted mt-3 mb-0">
                            Chargement des demandes...
                        </p>
                    </Card.Body>

                ) : error && registrations.length === 0 ? (
                    <Card.Body className="text-center py-5">
                        <p className="text-muted">
                            Les demandes n'ont pas pu être chargées.
                        </p>

                        <Button
                            variant="outline-primary"
                            onClick={loadRegistrations}
                        >
                            Réessayer
                        </Button>
                    </Card.Body>

                ) : filteredRegistrations.length === 0 ? (
                    <Card.Body className="text-center py-5">

                        <div className="text-secondary mb-3">
                            <iconify-icon
                                icon="solar:clipboard-check-bold-duotone"
                                style={{ fontSize: 65 }}
                            />
                        </div>

                        <h5 className="fw-bold">
                            {search
                                ? 'Aucun résultat trouvé'
                                : 'Aucune demande en attente'}
                        </h5>

                        <p className="text-muted mb-0">
                            {search
                                ? 'Essayez une autre recherche.'
                                : 'Toutes les demandes ont été traitées.'}
                        </p>

                    </Card.Body>

                ) : (
                    <Table
                        responsive
                        hover
                        className="align-middle mb-0"
                    >
                        <thead className="table-light">
                            <tr>
                                <th className="ps-4 py-3">
                                    Responsable
                                </th>
                                <th>Entreprise</th>
                                <th>Contact</th>
                                <th>Date</th>
                                <th>Statut</th>
                                <th className="text-end pe-4">
                                    Actions
                                </th>
                            </tr>
                        </thead>

                        <tbody>
                            {filteredRegistrations.map((reg) => {

                                const initials = (
                                    (reg.vcFirstName?.[0] || '') +
                                    (reg.vcLastName?.[0] || '')
                                ).toUpperCase();

                                const processing =
                                    processingId ===
                                    reg.registrationRequestId;

                                return (
                                    <tr key={reg.registrationRequestId}>

                                        <td className="ps-4 py-3">
                                            <div className="d-flex align-items-center gap-3">

                                                <div
                                                    className="rounded-circle bg-primary bg-opacity-10 text-primary fw-bold d-flex align-items-center justify-content-center"
                                                    style={{
                                                        width: 42,
                                                        height: 42,
                                                        flexShrink: 0
                                                    }}
                                                >
                                                    {initials || 'U'}
                                                </div>

                                                <div>
                                                    <div className="fw-semibold">
                                                        {reg.vcFirstName}{' '}
                                                        {reg.vcLastName}
                                                    </div>

                                                    <small className="text-muted">
                                                        Administrateur
                                                    </small>
                                                </div>

                                            </div>
                                        </td>

                                        <td>
                                            <span className="fw-semibold">
                                                {reg.vcCompanyName || '—'}
                                            </span>
                                        </td>

                                        <td>
                                            <div className="small">
                                                {reg.vcEmail || '—'}
                                            </div>

                                            <small className="text-muted">
                                                {reg.vcPhoneNumber || '—'}
                                            </small>
                                        </td>

                                        <td className="text-nowrap">
                                            {formatDate(reg.dtRequestedAt)}
                                        </td>

                                        <td>
                                            <Badge
                                                bg="warning"
                                                text="dark"
                                                className="rounded-pill px-3 py-2"
                                            >
                                                En attente
                                            </Badge>
                                        </td>

                                        <td className="text-end pe-4">
                                            <div className="d-flex justify-content-end gap-2">

                                                <Button
                                                    variant="outline-success"
                                                    size="sm"
                                                    className="rounded-3 text-nowrap"
                                                    disabled={isProcessing}
                                                    onClick={() =>
                                                        handleApproveClick(reg)
                                                    }
                                                >
                                                    {processing ? (
                                                        <Spinner
                                                            animation="border"
                                                            size="sm"
                                                        />
                                                    ) : (
                                                        <>
                                                            <iconify-icon
                                                                icon="solar:check-circle-linear"
                                                                className="me-1 align-middle"
                                                            />
                                                            Approuver
                                                        </>
                                                    )}
                                                </Button>

                                                <Button
                                                    variant="outline-danger"
                                                    size="sm"
                                                    className="rounded-3"
                                                    disabled={isProcessing}
                                                    onClick={() =>
                                                        handleRejectClick(reg)
                                                    }
                                                >
                                                    Rejeter
                                                </Button>

                                            </div>
                                        </td>

                                    </tr>
                                );
                            })}
                        </tbody>
                    </Table>
                )}
            </Card>

            {/* MODAL APPROBATION */}
            <Modal
                show={showApproveModal}
                onHide={closeModals}
                centered
                backdrop={isProcessing ? 'static' : true}
                keyboard={!isProcessing}
            >
                <Modal.Header closeButton={!isProcessing}>
                    <Modal.Title className="fw-bold">
                        Approuver la demande
                    </Modal.Title>
                </Modal.Header>

                <Modal.Body className="p-4">

                    {error && (
                        <Alert variant="danger">
                            {error}
                        </Alert>
                    )}

                    <div className="text-center mb-4">
                        <iconify-icon
                            icon="solar:shield-check-bold-duotone"
                            className="text-success"
                            style={{ fontSize: 65 }}
                        />
                    </div>

                    <h5 className="text-center fw-bold">
                        {selectedRegistration?.vcCompanyName}
                    </h5>

                    <p className="text-center text-muted">
                        {selectedRegistration?.vcFirstName}{' '}
                        {selectedRegistration?.vcLastName}
                    </p>

                    <Alert variant="light" className="border">
                        <strong>
                            Cette validation permettra de :
                        </strong>

                        <ul className="mt-2 mb-0">
                            <li>Créer l'entreprise.</li>
                            <li>Activer le compte utilisateur.</li>
                            <li>Attribuer le rôle ADMIN.</li>
                            <li>
                                Autoriser la gestion des boutiques.
                            </li>
                        </ul>
                    </Alert>

                </Modal.Body>

                <Modal.Footer>
                    <Button
                        variant="light"
                        disabled={isProcessing}
                        onClick={closeModals}
                    >
                        Annuler
                    </Button>

                    <Button
                        variant="success"
                        disabled={isProcessing}
                        onClick={() => processRegistration(true)}
                    >
                        {isProcessing && (
                            <Spinner
                                animation="border"
                                size="sm"
                                className="me-2"
                            />
                        )}

                        Confirmer l'approbation
                    </Button>
                </Modal.Footer>
            </Modal>

            {/* MODAL REJET */}
            <Modal
                show={showRejectModal}
                onHide={closeModals}
                centered
                backdrop={isProcessing ? 'static' : true}
                keyboard={!isProcessing}
            >
                <Modal.Header closeButton={!isProcessing}>
                    <Modal.Title className="fw-bold">
                        Rejeter la demande
                    </Modal.Title>
                </Modal.Header>

                <Form
                    onSubmit={(e) => {
                        e.preventDefault();
                        processRegistration(false);
                    }}
                >
                    <Modal.Body className="p-4">

                        {error && (
                            <Alert variant="danger">
                                {error}
                            </Alert>
                        )}

                        <p className="text-muted">
                            Demande concernant :
                            <strong className="d-block text-dark">
                                {selectedRegistration?.vcCompanyName}
                            </strong>
                        </p>

                        <Form.Group>
                            <Form.Label className="fw-semibold">
                                Motif du rejet
                            </Form.Label>

                            <Form.Control
                                as="textarea"
                                rows={4}
                                value={rejectReason}
                                maxLength={250}
                                disabled={isProcessing}
                                onChange={(e) =>
                                    setRejectReason(e.target.value)
                                }
                                placeholder="Indiquez le motif du rejet..."
                                required
                            />

                            <div className="text-end text-muted small mt-2">
                                {rejectReason.length}/250
                            </div>
                        </Form.Group>

                    </Modal.Body>

                    <Modal.Footer>
                        <Button
                            variant="light"
                            disabled={isProcessing}
                            onClick={closeModals}
                        >
                            Annuler
                        </Button>

                        <Button
                            variant="danger"
                            type="submit"
                            disabled={
                                isProcessing ||
                                !rejectReason.trim()
                            }
                        >
                            {isProcessing && (
                                <Spinner
                                    animation="border"
                                    size="sm"
                                    className="me-2"
                                />
                            )}

                            Confirmer le rejet
                        </Button>
                    </Modal.Footer>
                </Form>
            </Modal>

        </Container>
    );
};

export default AdminRegistrationValidation;