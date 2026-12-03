
/**
 * @file SuperAdminDashboard.js
 * @description Tableau de bord global du SUPER_ADMIN.
 */

import React, {
    useState,
    useEffect,
    useCallback,
    useRef
} from 'react';

import {
    Card,
    Row,
    Col,
    Spinner,
    Alert,
    Badge,
    Table,
    Button
} from 'react-bootstrap';

import { Link } from 'react-router-dom';
import { authAPI } from '../services/api';

import './SuperAdminDashboard.css';

// Extraction des données API
const rowsOf = (response) => {
    const rows = [
        response,
        response?.data,
        response?.data?.data
    ].find(Array.isArray);

    if (!rows) {
        throw new Error('Format de réponse inattendu.');
    }

    return rows;
};

// Formatage des dates
const dateOf = (value) => {
    const date = value ? new Date(value) : null;

    return date && !Number.isNaN(date.getTime())
        ? date.toLocaleDateString('fr-FR')
        : '—';
};

// Normalisation des rôles
const roleOf = (row) =>
    String(
        row.roleCode ??
        row.role ??
        row.vcCodeRole ??
        ''
    ).toUpperCase();

// Calcul des statistiques
const numberOf = (rows, predicate) =>
    rows === null
        ? '—'
        : rows.filter(predicate).length;

// Gestion des erreurs
const errorOf = (err) =>
    err?.response?.data?.message ||
    err?.message ||
    'Chargement impossible.';

// Composant statistique
const Metric = ({ label, value, icon, color }) => (
    <Col xs={12} sm={6} lg={4}>
        <Card className="sad-metric h-100">
            <Card.Body className="d-flex align-items-center gap-3 p-3 p-xl-4">

                <div className={`sad-metric-icon sad-tone-${color}`}>
                    <iconify-icon icon={icon} />
                </div>

                <div className="sad-metric-content">
                    <div className="sad-muted small mb-1">
                        {label}
                    </div>

                    <h3 className="fw-bold mb-0">
                        {value}
                    </h3>
                </div>

            </Card.Body>
        </Card>
    </Col>
);

const SuperAdminDashboard = () => {

    const [users, setUsers] = useState(null);
    const [pending, setPending] = useState(null);
    const [errors, setErrors] = useState([]);
    const [loading, setLoading] = useState(true);

    const sequence = useRef(0);

    // Chargement des données
    const load = useCallback(async () => {

        const request = ++sequence.current;

        setLoading(true);
        setErrors([]);

        const sources = [
            [
                'Utilisateurs',
                () => authAPI.getUsers(),
                setUsers
            ],
            [
                'Inscriptions',
                () => authAPI.getPendingAdminRegistrations(),
                setPending
            ]
        ];

        const results = await Promise.allSettled(
            sources.map(async ([, fetch]) =>
                rowsOf(await fetch())
            )
        );

        // Ignorer les anciennes requêtes
        if (request !== sequence.current) {
            return;
        }

        const failures = [];

        results.forEach((result, index) => {

            const [label, , setter] = sources[index];

            if (result.status === 'fulfilled') {
                setter(result.value);
            } else {
                setter(null);

                failures.push(
                    `${label} : ${errorOf(result.reason)}`
                );
            }
        });

        setErrors(failures);
        setLoading(false);

    }, []);

    // Chargement initial et actualisation
    useEffect(() => {

        load();

        window.addEventListener(
            'registrationProcessed',
            load
        );

        return () => {

            ++sequence.current;

            window.removeEventListener(
                'registrationProcessed',
                load
            );
        };

    }, [load]);

    return (
        <div className="sad-dashboard p-3 p-lg-4">

            {/* BANDEAU PRINCIPAL */}

            <section
                className="sad-hero mb-4"
                aria-labelledby="sad-title"
            >

                <iconify-icon
                    class="sad-hero-decoration"
                    icon="solar:buildings-bold-duotone"
                    aria-hidden="true"
                />

                <div className="sad-hero-content">

                    <div className="d-flex flex-wrap align-items-center gap-3 mb-2">

                        <h1
                            id="sad-title"
                            className="sad-title mb-0"
                        >
                            Tableau de bord global
                        </h1>

                        <Button
                            variant="light"
                            className="sad-refresh"
                            disabled={loading}
                            onClick={load}
                        >
                            {loading ? (
                                <Spinner
                                    animation="border"
                                    size="sm"
                                />
                            ) : (
                                <iconify-icon
                                    icon="solar:refresh-bold"
                                />
                            )}

                            {loading
                                ? 'Chargement...'
                                : 'Actualiser'}
                        </Button>

                    </div>

                    <p className="sad-subtitle">
                        Administration de la plateforme StockDash
                    </p>

                    <div className="sad-hero-stats">

                        {[
                            [
                                users?.length ?? '—',
                                'Utilisateurs'
                            ],
                            [
                                pending?.length ?? '—',
                                'Demandes en attente'
                            ]
                        ].map(([value, label]) => (

                            <div
                                className="sad-hero-stat"
                                key={label}
                            >
                                <strong>{value}</strong>
                                <span>{label}</span>
                            </div>

                        ))}

                    </div>

                </div>

            </section>

            {/* VUE D'ENSEMBLE */}

            <div className="sad-section-heading mb-3">

                <iconify-icon
                    icon="solar:widget-bold-duotone"
                />

                Vue d’ensemble

                <span className="sad-role ms-auto">
                    SUPER_ADMIN
                </span>

            </div>

            {/* ERREURS */}

            {errors.length > 0 && (
                <Alert variant="warning">

                    {errors.map((message, i) => (
                        <div key={i}>
                            {message}
                        </div>
                    ))}

                </Alert>
            )}

            {/* STATISTIQUES UTILISATEURS */}

            <Row className="g-3 mb-4">

                <Metric
                    label="Administrateurs"
                    value={numberOf(
                        users,
                        r => roleOf(r) === 'ADMIN'
                    )}
                    icon="solar:shield-user-bold-duotone"
                    color="primary"
                />

                <Metric
                    label="Gérants"
                    value={numberOf(
                        users,
                        r => roleOf(r) === 'MANAGER'
                    )}
                    icon="solar:user-rounded-bold-duotone"
                    color="success"
                />

                <Metric
                    label="Caissiers"
                    value={numberOf(
                        users,
                        r => ['CASHIER', 'CAISSIER']
                            .includes(roleOf(r))
                    )}
                    icon="solar:wallet-bold-duotone"
                    color="secondary"
                />

            </Row>

            {/* DEMANDES D'INSCRIPTION */}

            <Card className="sad-panel mb-4 overflow-hidden">

                <Card.Header className="sad-panel-header p-3 d-flex flex-wrap align-items-center justify-content-between gap-2">

                    <h5 className="fw-bold mb-0">
                        Demandes d'inscription
                    </h5>

                    <Link
                        to="/admin/registrations/pending"
                        className="btn btn-primary"
                    >
                        Voir et valider les demandes
                    </Link>

                </Card.Header>

                <Table
                    responsive
                    hover
                    className="sad-table align-middle mb-0"
                >

                    <thead className="sad-table-head">

                        <tr>
                            <th className="ps-4">
                                Responsable
                            </th>
                            <th>Contact</th>
                            <th>Entreprise</th>
                            <th>Date</th>
                            <th>Statut</th>
                        </tr>

                    </thead>

                    <tbody>

                        {(pending || []).map(row => (

                            <tr
                                key={
                                    row.registrationRequestId ??
                                    row.inscriptionId
                                }
                            >

                                <td className="ps-4 fw-semibold">

                                    {row.vcFirstName ??
                                        row.vcPrenom ??
                                        ''}

                                    {' '}

                                    {row.vcLastName ??
                                        row.vcNom ??
                                        ''}

                                </td>

                                <td>

                                    <div>
                                        {row.vcEmail || '—'}
                                    </div>

                                    <small className="text-muted">

                                        {row.vcPhoneNumber ??
                                            row.vcTelephone ??
                                            '—'}

                                    </small>

                                </td>

                                <td>

                                    {row.vcCompanyName ??
                                        row.vcNomEntreprise ??
                                        row.vcNomEntrepriseDemandee ??
                                        '—'}

                                </td>

                                <td>

                                    {dateOf(
                                        row.dtRequestedAt ??
                                        row.dtCreation
                                    )}

                                </td>

                                <td>

                                    <Badge
                                        bg="warning"
                                        text="dark"
                                        className="sad-status"
                                    >
                                        En attente
                                    </Badge>

                                </td>

                            </tr>

                        ))}

                        {!pending?.length && (

                            <tr>

                                <td
                                    colSpan={5}
                                    className="text-center text-muted py-4"
                                >

                                    {loading
                                        ? 'Chargement...'
                                        : pending === null
                                            ? 'Données indisponibles.'
                                            : 'Aucune demande en attente.'}

                                </td>

                            </tr>

                        )}

                    </tbody>

                </Table>

            </Card>

        </div>
    );
};

export default SuperAdminDashboard;
