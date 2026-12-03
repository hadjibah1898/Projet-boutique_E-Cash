/**
 * @file MultiEntreprisesView.js
 * @description Vue Multi-Entreprises réservée au SUPER_ADMIN.
 * Consultation, recherche, filtrage, modification et gestion des statuts des entreprises.
 * Exclusivement React-Bootstrap. Aucun fichier CSS personnalisé.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Container,
  Row,
  Col,
  Card,
  CardBody,
  CardTitle,
  CardSubtitle,
  Table,
  Button,
  Form,
  InputGroup,
  Badge,
  Spinner,
  Alert,
  Pagination,
  OverlayTrigger,
  Tooltip
} from 'react-bootstrap';
import { companyAPI } from '../services/api';
import EntrepriseDetailsModal from './EntrepriseDetailsModal';
import EntrepriseEditModal from './EntrepriseEditModal';
import EntrepriseStatusModal from './EntrepriseStatusModal';

const I18N = {
  total: 'Total des entreprises',
  active: 'Entreprises actives',
  inactive: 'Entreprises désactivées',
  searchPlaceholder: 'Rechercher par nom, RCCM, email ou téléphone…',
  filterAll: 'Toutes',
  filterActive: 'Actives',
  filterInactive: 'Désactivées',
  filterInit: 'État d’initialisation',
  filterInitAll: 'Toutes',
  filterInitYes: 'Initialisées',
  filterInitNo: 'Non initialisées',
  sortAlpha: 'Tri alphabétique',
  sortDate: 'Par date de création',
  reset: 'Réinitialiser les filtres',
  refresh: 'Actualiser',
  view: 'Voir les détails',
  edit: 'Modifier',
  deactivate: 'Désactiver',
  activate: 'Réactiver',
  empty: 'Aucune entreprise trouvée.',
  loading: 'Chargement du parc des entreprises…',
  error: 'Impossible de charger les entreprises.',
  perPage: 'Entreprises par page'
};

const dateOf = (value) => {
  if (!value) return 'Non renseignée';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date invalide' : date.toLocaleDateString('fr-FR');
};

const activeOf = (row) => {
  const value = row.btEnabled ?? row.btActif ?? row.active;
  return value === true || value === 1 ? true : value === false || value === 0 ? false : null;
};

const display = (value) =>
  value == null || value === '' ? 'Non renseigné' : String(value);

const MultiEntreprisesView = () => {
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filtres
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all, active, inactive
  const [initFilter, setInitFilter] = useState('all'); // all, true, false
  const [sortBy, setSortBy] = useState('name'); // name, date
  const [sortDir, setSortDir] = useState('asc'); // asc, desc

  // Pagination
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  // Modals
  const [selectedCompany, setSelectedCompany] = useState(null); // { id, name, isActive }
  const [editCompany, setEditCompany] = useState(null); // { id, data }
  const [detailCompanyId, setDetailCompanyId] = useState(null);

  const sequence = useRef(0);

  const load = useCallback(async () => {
    const request = ++sequence.current;
    setLoading(true);
    setError(null);
    try {
      const data = await companyAPI.getParc();
      if (request !== sequence.current) return;
      setCompanies(Array.isArray(data) ? data : []);
    } catch (err) {
      if (request !== sequence.current) return;
      setError(err?.response?.data?.message || err?.message || I18N.error);
      setCompanies([]);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Filtrage et tri côté frontend
  const filtered = React.useMemo(() => {
    let result = companies.filter(row => {
      const term = search.trim().toLowerCase();
      if (!term) return true;
      const haystack = [
        row.vcCompanyName,
        row.vcRccm,
        row.vcEmail,
        row.vcPhoneNumber
      ].join(' ').toLowerCase();
      return haystack.includes(term);
    });

    if (statusFilter === 'active') {
      result = result.filter(row => activeOf(row) === true);
    } else if (statusFilter === 'inactive') {
      result = result.filter(row => activeOf(row) === false);
    }

    if (initFilter === 'true') {
      result = result.filter(row => row.btInitialisee === true);
    } else if (initFilter === 'false') {
      result = result.filter(row => row.btInitialisee === false);
    }

    result.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') {
        const na = String(a.vcCompanyName ?? '').toLowerCase();
        const nb = String(b.vcCompanyName ?? '').toLowerCase();
        cmp = na.localeCompare(nb);
      } else {
        const da = new Date(a.dtCreatedAt ?? 0).getTime();
        const db = new Date(b.dtCreatedAt ?? 0).getTime();
        cmp = da - db;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return result;
  }, [companies, search, statusFilter, initFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * perPage, currentPage * perPage);

  const totalCount = companies.length;
  const activeCount = companies.filter(r => activeOf(r) === true).length;
  const inactiveCount = companies.filter(r => activeOf(r) === false).length;

  const handleResetFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setInitFilter('all');
    setSortBy('name');
    setSortDir('asc');
    setPage(1);
  };

  const handleView = (row) => {
    setDetailCompanyId(row.companyId);
  };

  const handleEdit = (row) => {
    setEditCompany({ id: row.companyId, data: row });
  };

  const handleStatus = (row) => {
    setSelectedCompany({ id: row.companyId, name: row.vcCompanyName, isActive: activeOf(row) === true });
  };

  const handleRefresh = () => {
    load();
  };

  const handleSave = () => {
    setEditCompany(null);
    load();
  };

  const handleStatusConfirm = () => {
    setSelectedCompany(null);
    load();
  };

  const statusBadge = (isActive) => (
    <Badge
      bg={isActive === true ? 'success' : isActive === false ? 'secondary' : 'light'}
      text={isActive === true || isActive === false ? 'dark' : 'dark'}
      className="fw-semibold"
    >
      {isActive === true ? 'Active' : isActive === false ? 'Désactivée' : 'Inconnu'}
    </Badge>
  );

  return (
    <Container fluid className="py-4">
      {/* En-tête principal */}
      <Card className="mb-4 border-0 shadow-sm">
        <CardBody className="p-4">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-3">
            <div>
              <div className="d-flex align-items-center gap-2">
                <iconify-icon icon="solar:buildings-bold-duotone" className="text-primary" style={{ fontSize: '2rem' }} />
                <div>
                  <CardTitle className="mb-1 fw-bold">Vue Multi-Entreprises</CardTitle>
                  <CardSubtitle className="text-muted">Gestion et supervision du parc des entreprises</CardSubtitle>
                </div>
              </div>
            </div>
            <Button
              variant="outline-primary"
              onClick={handleRefresh}
              disabled={loading}
            >
              {loading ? (
                <Spinner animation="border" size="sm" className="me-2" />
              ) : (
                <iconify-icon icon="solar:refresh-bold" />
              )}
              {loading ? 'Chargement…' : I18N.refresh}
            </Button>
          </div>

          {/* Indicateurs de gestion */}
          <Row className="g-3">
            <Col xs={12} sm={6} lg={4}>
              <Card className="h-100 border-start border-primary border-3 shadow-sm">
                <CardBody>
                  <CardSubtitle className="text-muted small d-block mb-1">{I18N.total}</CardSubtitle>
                  <h3 className="fw-bold mb-0 text-body">{totalCount}</h3>
                </CardBody>
              </Card>
            </Col>
            <Col xs={12} sm={6} lg={4}>
              <Card className="h-100 border-start border-success border-3 shadow-sm">
                <CardBody>
                  <CardSubtitle className="text-muted small d-block mb-1">{I18N.active}</CardSubtitle>
                  <h3 className="fw-bold mb-0 text-success">{activeCount}</h3>
                </CardBody>
              </Card>
            </Col>
            <Col xs={12} sm={6} lg={4}>
              <Card className="h-100 border-start border-danger border-3 shadow-sm">
                <CardBody>
                  <CardSubtitle className="text-muted small d-block mb-1">{I18N.inactive}</CardSubtitle>
                  <h3 className="fw-bold mb-0 text-danger">{inactiveCount}</h3>
                </CardBody>
              </Card>
            </Col>
          </Row>
        </CardBody>
      </Card>

      {error && (
        <Alert variant="danger" className="mb-3">
          {error}
          <Button variant="link" className="ms-2 p-0" onClick={load}>
            <iconify-icon icon="solar:refresh-bold" className="align-middle me-1" /> Réessayer
          </Button>
        </Alert>
      )}

      {/* Recherche et filtres */}
      <Card className="mb-4 border-0 shadow-sm">
        <CardBody className="p-4">
          <Row className="g-3 align-items-end">
            <Col xs={12} lg={7}>
              <Form.Group className="mb-0">
                <Form.Label className="form-label-small">Recherche</Form.Label>
                <InputGroup className="mb-2">
                  <InputGroup.Text><iconify-icon icon="solar:search-bold-duotone" /></InputGroup.Text>
                  <Form.Control
                    type="text"
                    placeholder={I18N.searchPlaceholder}
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                </InputGroup>
              </Form.Group>
            </Col>
            <Col xs={12} sm={6} lg={2}>
              <Form.Group className="mb-0">
                <Form.Label className="form-label-small">Statut</Form.Label>
                <Form.Select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                >
                  <option value="all">{I18N.filterAll}</option>
                  <option value="active">{I18N.filterActive}</option>
                  <option value="inactive">{I18N.filterInactive}</option>
                </Form.Select>
              </Form.Group>
            </Col>
            <Col xs={12} sm={6} lg={2}>
              <Form.Group className="mb-0">
                <Form.Label className="form-label-small">{I18N.filterInit}</Form.Label>
                <Form.Select
                  value={initFilter}
                  onChange={e => setInitFilter(e.target.value)}
                >
                  <option value="all">{I18N.filterInitAll}</option>
                  <option value="true">{I18N.filterInitYes}</option>
                  <option value="false">{I18N.filterInitNo}</option>
                </Form.Select>
              </Form.Group>
            </Col>
            <Col xs={12} sm={6} lg={1}>
              <Form.Group className="mb-0 d-grid">
                <Form.Label className="form-label-small visually-hidden">{I18N.sortAlpha}</Form.Label>
                <Button
                  variant="outline-secondary"
                  onClick={() => setSortBy(sortBy === 'name' ? 'date' : 'name')}
                  size="sm"
                >
                  {sortBy === 'name' ? I18N.sortAlpha : I18N.sortDate}
                </Button>
              </Form.Group>
            </Col>
            <Col xs={12} lg={1}>
              <div className="d-grid gap-2">
                <Button variant="outline-secondary" onClick={handleResetFilters} size="sm">
                  {I18N.reset}
                </Button>
              </div>
            </Col>
          </Row>
        </CardBody>
      </Card>

      {/* Tableau des entreprises */}
      <Card className="border-0 shadow-sm">
        <CardBody className="p-0">
          {loading ? (
            <div className="p-4 text-center">
              <Spinner animation="border" variant="primary" />
              <p className="mt-3 mb-0 text-muted">{I18N.loading}</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-4 text-center">
              <iconify-icon icon="solar:folder-search-bold-duotone" className="text-muted" style={{ fontSize: '3rem', opacity: 0.5 }} />
              <p className="mt-3 mb-0 text-muted">{search ? 'Aucun résultat pour cette recherche.' : I18N.empty}</p>
            </div>
          ) : (
            <>
              <div className="table-responsive">
                <Table responsive hover striped className="mb-0 align-middle">
                  <thead className="table-light">
                    <tr>
                      <th>Entreprise</th>
                      <th>RCCM</th>
                      <th>Contact</th>
                      <th className="text-center">Boutiques</th>
                      <th className="text-center">Affectations</th>
                      <th className="text-center">Produits</th>
                      <th>Création</th>
                      <th>Statut</th>
                      <th className="text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginated.map(row => {
                      const isActive = activeOf(row) === true;
                      return (
                        <tr key={row.companyId}>
                          <td className="fw-semibold">{display(row.vcCompanyName)}</td>
                          <td>{display(row.vcRccm)}</td>
                          <td>
                            <div>{display(row.vcEmail)}</div>
                            <small className="text-muted">{display(row.vcPhoneNumber)}</small>
                          </td>
                          <td className="text-center">{row.iNombreBoutiques ?? 0}</td>
                          <td className="text-center">{row.iNombreUtilisateurs ?? 0}</td>
                          <td className="text-center">{row.iNombreProduits ?? 0}</td>
                          <td>{dateOf(row.dtCreatedAt)}</td>
                          <td>{statusBadge(isActive)}</td>
                          <td className="text-center">
                            <div className="d-flex justify-content-center gap-1">
                              <OverlayTrigger
                                placement="top"
                                overlay={<Tooltip>{I18N.view}</Tooltip>}
                              >
                                <Button
                                  variant="link"
                                  className="p-1 text-primary"
                                  onClick={() => handleView(row)}
                                  aria-label={`Voir les détails de ${row.vcCompanyName}`}
                                >
                                  <iconify-icon icon="solar:eye-bold" style={{ fontSize: '20px' }} />
                                </Button>
                              </OverlayTrigger>
                              <OverlayTrigger
                                placement="top"
                                overlay={<Tooltip>{I18N.edit}</Tooltip>}
                              >
                                <Button
                                  variant="link"
                                  className="p-1 text-warning"
                                  onClick={() => handleEdit(row)}
                                  aria-label={`Modifier ${row.vcCompanyName}`}
                                >
                                  <iconify-icon icon="solar:edit-bold-duotone" style={{ fontSize: '20px' }} />
                                </Button>
                              </OverlayTrigger>
                              <OverlayTrigger
                                placement="top"
                                overlay={<Tooltip>{isActive ? I18N.deactivate : I18N.activate}</Tooltip>}
                              >
                                <Button
                                  variant="link"
                                  className={`p-1 ${isActive ? 'text-danger' : 'text-success'}`}
                                  onClick={() => handleStatus(row)}
                                  aria-label={`${isActive ? 'Désactiver' : 'Réactiver'} ${row.vcCompanyName}`}
                                >
                                  <iconify-icon
                                    icon={isActive ? 'solar:pause-bold-duotone' : 'solar:play-bold-duotone'}
                                    style={{ fontSize: '20px' }}
                                  />
                                </Button>
                              </OverlayTrigger>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </div>

              {/* Pagination */}
              <div className="d-flex justify-content-between align-items-center p-3 border-top">
                <span className="text-muted small">
                  {((currentPage - 1) * perPage) + 1} – {Math.min(currentPage * perPage, filtered.length)} sur {filtered.length}
                </span>
                <div className="d-flex align-items-center gap-2">
                  <span className="text-muted small me-2">{I18N.perPage}:</span>
                  <Form.Select
                    value={perPage}
                    onChange={e => {
                      setPerPage(Number(e.target.value));
                      setPage(1);
                    }}
                    custom
                    size="sm"
                    style={{ width: '80px', display: 'inline-block' }}
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                  </Form.Select>
                </div>
                <Pagination
                  size="sm"
                  className="mb-0"
                  active={currentPage}
                  onChange={e => setPage(Number(e.target.key))}
                  first={currentPage > 1}
                  last={currentPage < totalPages}
                  prev={currentPage > 1}
                  next={currentPage < totalPages}
                />
              </div>
            </>
          )}
        </CardBody>
      </Card>

      {/* Modals */}
      <EntrepriseDetailsModal
        companyId={detailCompanyId}
        onHide={() => setDetailCompanyId(null)}
      />
      <EntrepriseEditModal
        companyId={editCompany?.id}
        initialData={editCompany?.data}
        onSave={handleSave}
        onHide={() => setEditCompany(null)}
      />
      <EntrepriseStatusModal
        companyId={selectedCompany?.id}
        companyName={selectedCompany?.name}
        isActive={selectedCompany?.isActive}
        onConfirm={handleStatusConfirm}
        onHide={() => setSelectedCompany(null)}
      />
    </Container>
  );
};

export default MultiEntreprisesView;