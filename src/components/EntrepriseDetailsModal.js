
/**
 * @file EntrepriseDetailsModal.js
 * @description Fiche entreprise réservée au SUPER_ADMIN.
 */

import React, { useEffect, useState } from 'react';

import {
    Modal,
    Button,
    Spinner,
    Alert,
    Badge,
    Row,
    Col,
    Card,
    CardBody,
    CardHeader,
    ListGroup,
    ListGroupItem
} from 'react-bootstrap';

import { companyAPI } from '../services/api';


const display = (value) =>
    value == null || value === ''
        ? 'Non renseigné'
        : String(value);


const dateOf = (value) => {

    if (!value) return 'Non renseignée';

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? 'Date invalide'
        : date.toLocaleString('fr-FR');
};


function EntrepriseDetailsModal({ companyId, onHide }) {

    const [result, setResult] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const [error, setError] = useState(null);


    useEffect(() => {

        let cancelled = false;

        setResult(null);
        setError(null);

        if (companyId != null) {

            Promise.resolve()
                .then(() => companyAPI.getParcById(companyId))
                .then(data => {

                    if (!cancelled) {

                        setResult({
                            companyId,
                            attempt,
                            data
                        });
                    }
                })
                .catch(err => {

                    if (!cancelled) {

                        setError(
                            err?.response?.data?.message ||
                            err?.message ||
                            'Chargement impossible.'
                        );
                    }
                });
        }

        return () => {
            cancelled = true;
        };

    }, [companyId, attempt]);


    const current =
        result?.companyId === companyId &&
        result?.attempt === attempt
            ? result
            : null;

    const c = current?.data;


    return (

        <Modal
            show={companyId != null}
            onHide={onHide}
            size="lg"
            centered
            scrollable
            aria-labelledby="edm-title"
        >

            <Modal.Header closeButton>

                <Modal.Title id="edm-title">
                    Détails de l’entreprise
                </Modal.Title>

            </Modal.Header>


            <Modal.Body>

                {error && (
                    <Alert variant="danger" className="mb-3">
                        {error}
                        <Button
                            variant="link"
                            className="ms-2 p-0"
                            onClick={() => {
                                setError(null);
                                if (companyId != null) {
                                    setAttempt(prev => prev + 1);
                                }
                            }}
                        >
                            Réessayer
                        </Button>
                    </Alert>
                )}

                {!current && !error && (

                    <div
                        className="text-center py-5"
                        role="status"
                    >

                        <Spinner
                            animation="border"
                            variant="primary"
                        />

                        <p className="mt-3 mb-0">
                            Chargement de la fiche...
                        </p>

                    </div>
                )}


                {current && !error && (

                    <>

                        {/* En-tête de la fiche */}
                        <Card className="mb-3 border-0 shadow-sm">
                            <CardHeader className="bg-primary text-white py-3" style={{ borderRadius: '0.65rem 0.65rem 0 0' }}>
                                <div className="d-flex align-items-center gap-2">
                                    <iconify-icon icon="solar:building-bold-duotone" style={{ fontSize: '1.5rem' }} />
                                    <span className="fw-semibold">{display(c.vcCompanyName)}</span>
                                </div>
                            </CardHeader>
                            <CardBody className="py-3">
                                <Row className="g-3">
                                    <Col md={6}>
                                        <Badge bg={c.btActif === true ? 'success' : 'secondary'} className="fw-semibold">
                                            {c.btActif === true ? 'Actif' : 'Désactivé'}
                                        </Badge>
                                    </Col>
                                    <Col md={6} className="text-end">
                                        <small className="text-muted">ID : {display(c.companyId)}</small>
                                    </Col>
                                </Row>
                            </CardBody>
                        </Card>

                        {/* Indicateurs */}
                        <h5 className="mt-4 mb-3 fw-bold">Indicateurs</h5>
                        <Row className="g-3 mb-4">
                            <Col xs={12} md={4}>
                                <Card className="h-100 border-0 shadow-sm bg-body-tertiary">
                                    <CardBody className="text-center py-3">
                                        <div className="text-muted small">Boutiques</div>
                                        <h4 className="fw-bold mb-0">{c.iNombreBoutiques ?? 0}</h4>
                                    </CardBody>
                                </Card>
                            </Col>
                            <Col xs={12} md={4}>
                                <Card className="h-100 border-0 shadow-sm bg-body-tertiary">
                                    <CardBody className="text-center py-3">
                                        <div className="text-muted small">Affectations actives</div>
                                        <h4 className="fw-bold mb-0">{c.iNombreUtilisateurs ?? 0}</h4>
                                    </CardBody>
                                </Card>
                            </Col>
                            <Col xs={12} md={4}>
                                <Card className="h-100 border-0 shadow-sm bg-body-tertiary">
                                    <CardBody className="text-center py-3">
                                        <div className="text-muted small">Produits</div>
                                        <h4 className="fw-bold mb-0">{c.iNombreProduits ?? 0}</h4>
                                    </CardBody>
                                </Card>
                            </Col>
                        </Row>


                        {/* Informations administratives */}
                        <h5 className="mb-3 fw-bold">Informations administratives</h5>
                        <ListGroup className="mb-4 flush">
                            {[
                                ['RCCM', display(c.vcRccm)],
                                ['Email', display(c.vcEmail)],
                                ['Téléphone', display(c.vcPhoneNumber)],
                                ['Devise', display(c.vcCurrency)],
                                ['Date de création', dateOf(c.dtCreatedAt)],
                                ['Inscription associée', display(c.inscriptionOrigineId)]
                            ].map(([label, value], idx) => (
                                <ListGroupItem key={idx} className="d-flex justify-content-between align-items-center bg-transparent border-0 py-2">
                                    <span className="text-muted small fw-semibold">{label}</span>
                                    <span>{value}</span>
                                </ListGroupItem>
                            ))}
                        </ListGroup>


                        {/* État de fonctionnement */}
                        <h5 className="mb-3 fw-bold">État de fonctionnement</h5>
                        <Card className="border-0 shadow-sm mb-3">
                            <CardBody className="py-3">
                                <div className="d-flex align-items-start gap-3 mb-3">
                                    <div className="bg-primary-subtle text-primary rounded-circle d-flex align-items-center justify-content-center" style={{ width: '48px', height: '48px' }}>
                                        <iconify-icon icon={c.btInitialisee === true ? 'solar:check-circle-bold-duotone' : 'solar:alert-triangle-bold-duotone'} style={{ fontSize: '20px' }} />
                                    </div>
                                    <div>
                                        <div className="fw-semibold">
                                            {c.btInitialisee === true
                                                ? 'Initialisation détectée'
                                                : c.btInitialisee === false
                                                    ? 'Initialisation non détectée'
                                                    : 'État inconnu'}
                                        </div>
                                        <small className="text-muted d-block">
                                            Indicateur basé sur les catégories
                                            de dépenses et la numérotation
                                            des documents.
                                        </small>
                                    </div>
                                </div>
                                <hr />
                                <div className="d-flex align-items-start gap-3">
                                    <div className="bg-light rounded-circle d-flex align-items-center justify-content-center" style={{ width: '48px', height: '48px' }}>
                                        <iconify-icon icon="solar:clock-bold-duotone" style={{ fontSize: '20px' }} />
                                    </div>
                                    <div>
                                        <div className="fw-semibold">Dernière vente enregistrée</div>
                                        <div>
                                            {c.dtDerniereVente == null
                                                ? 'Aucune vente enregistrée'
                                                : dateOf(c.dtDerniereVente)}
                                        </div>
                                    </div>
                                </div>
                            </CardBody>
                        </Card>

                        <p className="small text-muted mt-3 mb-0">

                            Les boutiques et produits incluent
                            les éléments désactivés.
                            Les affectations actives ne représentent
                            pas nécessairement des utilisateurs distincts.

                        </p>

                    </>
                )}

            </Modal.Body>


            <Modal.Footer>

                <Button
                    variant="secondary"
                    onClick={onHide}
                >
                    Fermer
                </Button>

            </Modal.Footer>

        </Modal>
    );
}


export default EntrepriseDetailsModal;
