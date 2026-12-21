
import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
  RotateCcw,
} from 'lucide-react'

import {
  getTransactions,
  getTransactionById,
} from '../services/api'

import './TransactionsPanel.css'

const PAGE_SIZE = 10

const TRANSACTION_TYPES = [
  'CASH_OUT',
  'TRANSFER',
  'PAYMENT',
  'CASH_IN',
  'DEBIT',
]

const DECISIONS = [
  { value: 'FLAGGED_FOR_REVIEW', label: 'Requires review' },
  { value: 'NOT_FLAGGED', label: 'Not flagged' },
]

const number = (value) =>
  Number(value ?? 0).toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  })

const currency = (value) =>
  `₹${Number(value ?? 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

const formatDate = (value) => {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

const getErrorMessage = (error) => {
  if (error?.response?.data?.detail) {
    const detail = error.response.data.detail

    return typeof detail === 'string'
      ? detail
      : 'The server returned an error while loading transactions.'
  }

  if (error?.message === 'Network Error') {
    return 'Unable to connect to the backend. Check that FastAPI is running.'
  }

  return error?.message || 'Unable to load transaction records.'
}

const unwrapResponse = (response) => {
  const data = response?.data ?? response

  return data?.data ?? data
}

function DecisionBadge({ decision }) {
  const flagged = decision === 'FLAGGED_FOR_REVIEW'

  return (
    <span
      className={`decision-badge ${
        flagged ? 'flagged' : 'not-flagged'
      }`}
    >
      {flagged ? (
        <ShieldAlert size={13} />
      ) : (
        <ShieldCheck size={13} />
      )}

      {flagged ? 'REQUIRES REVIEW' : 'NOT FLAGGED'}
    </span>
  )
}

function DetailRow({ label, value }) {
  return (
    <div className="transaction-detail-row">
      <span>{label}</span>
      <strong>{value ?? '—'}</strong>
    </div>
  )
}

function TransactionDetailsModal({
  transaction,
  loading,
  error,
  onClose,
}) {
  if (!transaction && !loading && !error) return null

  const score = Number(
    transaction?.risk_score_percent ??
    Number(transaction?.fraud_score ?? 0) * 100
  )

  return (
    <div
      className="transaction-modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="transaction-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="transaction-modal-title"
      >
        <div className="transaction-modal-header">
          <div>
            <span className="eyebrow">TRANSACTION INVESTIGATION</span>
            <h3 id="transaction-modal-title">
              Transaction Details
            </h3>
            <p>
              Review the transaction information returned by the backend.
            </p>
          </div>

          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close transaction details"
          >
            <X size={19} />
          </button>
        </div>

        {loading ? (
          <div className="table-loading">
            <LoaderCircle className="spin" size={22} />
            Loading transaction details...
          </div>
        ) : error ? (
          <div className="transactions-error">
            <AlertTriangle size={18} />
            {error}
          </div>
        ) : transaction ? (
          <div className="transaction-modal-content">
            <div className="transaction-detail-highlight">
              <div>
                <span>TRANSACTION ID</span>
                <strong>#{transaction.id}</strong>
              </div>

              <div>
                <span>MODEL RISK SCORE</span>
                <strong>{score.toFixed(2)}%</strong>
              </div>

              <DecisionBadge decision={transaction.decision} />
            </div>

            <h4>Transaction Information</h4>

            <div className="transaction-detail-grid">
              <DetailRow
                label="Transaction Type"
                value={transaction.transaction_type}
              />

              <DetailRow
                label="Transaction Step"
                value={number(transaction.step)}
              />

              <DetailRow
                label="Amount"
                value={currency(transaction.amount)}
              />

              <DetailRow
                label="Previous Origin Balance"
                value={currency(transaction.old_balance_orig)}
              />

              <DetailRow
                label="Previous Destination Balance"
                value={currency(transaction.old_balance_dest)}
              />

              <DetailRow
                label="Origin Insufficient Balance"
                value={
                  transaction.origin_insufficient_balance
                    ? 'Yes'
                    : 'No'
                }
              />

              <DetailRow
                label="Destination Initially Empty"
                value={
                  transaction.destination_initial_zero
                    ? 'Yes'
                    : 'No'
                }
              />

              <DetailRow
                label="Prediction"
                value={transaction.prediction === 1 ? 'Flagged' : 'Not flagged'}
              />

              <DetailRow
                label="Decision Threshold"
                value={transaction.decision_threshold}
              />

              <DetailRow
                label="Model"
                value={transaction.model ?? transaction.model_name}
              />

              <DetailRow
                label="Experiment"
                value={transaction.experiment}
              />

              <DetailRow
                label="Dataset"
                value={transaction.dataset}
              />

              <DetailRow
                label="Created At"
                value={formatDate(transaction.created_at)}
              />
            </div>

            <div className="transaction-detail-disclaimer">
              <AlertTriangle size={15} />
              A flagged transaction is a model-generated review decision,
              not confirmation of actual fraud. The risk score is not a
              calibrated real-world fraud probability.
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function TransactionsPanel() {
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [transactionType, setTransactionType] = useState('')
  const [decision, setDecision] = useState('')
  const [page, setPage] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)

  const [transactions, setTransactions] = useState([])
  const [totalRecords, setTotalRecords] = useState(0)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)

  const [selectedTransaction, setSelectedTransaction] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')

  // Debounce search to avoid unnecessary API requests.
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(0)
    }, 400)

    return () => window.clearTimeout(timeout)
  }, [searchInput])

  // Fetch records from the backend.
  useEffect(() => {
    let active = true

    const loadTransactions = async () => {
      setLoading(true)
      setError('')

      if (refreshKey > 0) {
        setRefreshing(true)
      }

      const params = {
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }

      if (search) params.search = search
      if (transactionType) {
        params.transaction_type = transactionType
      }
      if (decision) params.decision = decision

      try {
        const response = await getTransactions(params)
        const data = unwrapResponse(response)

        if (!active) return

        const records = Array.isArray(data?.transactions)
          ? data.transactions
          : Array.isArray(data?.records)
            ? data.records
            : Array.isArray(data?.items)
              ? data.items
              : []

        const count = Number(
          data?.total_records ??
          data?.total ??
          records.length
        )

        setTransactions(records)
        setTotalRecords(Number.isFinite(count) ? count : records.length)
        setLastUpdated(new Date())
      } catch (requestError) {
        if (!active) return

        setTransactions([])
        setTotalRecords(0)
        setError(getErrorMessage(requestError))
      } finally {
        if (active) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    }

    loadTransactions()

    return () => {
      active = false
    }
  }, [
    page,
    search,
    transactionType,
    decision,
    refreshKey,
  ])

  const refreshRecords = useCallback(() => {
    setRefreshKey((current) => current + 1)
  }, [])

  const clearFilters = () => {
    setSearchInput('')
    setSearch('')
    setTransactionType('')
    setDecision('')
    setPage(0)
  }

  const openTransaction = async (id) => {
    setSelectedTransaction(null)
    setDetailError('')
    setDetailLoading(true)

    try {
      const response = await getTransactionById(id)
      const data = unwrapResponse(response)

      const transaction = data?.transaction ?? data

      if (!transaction || transaction.id === undefined) {
        throw new Error(
          'Transaction details were not returned in the expected format.'
        )
      }

      setSelectedTransaction(transaction)
    } catch (requestError) {
      setDetailError(getErrorMessage(requestError))
    } finally {
      setDetailLoading(false)
    }
  }

  const closeTransaction = () => {
    setSelectedTransaction(null)
    setDetailError('')
    setDetailLoading(false)
  }

  const hasFilters = Boolean(
    searchInput || transactionType || decision
  )

  const totalPages = Math.ceil(totalRecords / PAGE_SIZE)

  const startRecord =
    totalRecords === 0 ? 0 : page * PAGE_SIZE + 1

  const endRecord = Math.min(
    (page + 1) * PAGE_SIZE,
    totalRecords
  )

  return (
    <section className="transactions-workspace">
      <div className="transactions-page-heading">
        <div>
          <div className="eyebrow">
            <Filter size={14} />
            TRANSACTION INTELLIGENCE
          </div>

          <h2>Transactions</h2>

          <p>
            Search, filter and investigate transaction records stored in
            your database.
          </p>
        </div>

        <button
          type="button"
          className="primary-button"
          onClick={refreshRecords}
          disabled={refreshing || loading}
        >
          <RefreshCw
            size={15}
            className={refreshing ? 'spin' : ''}
          />
          Refresh records
        </button>
      </div>

      <div className="transactions-summary-card">
        <div>
          <span>TOTAL MATCHING RECORDS</span>
          <strong>
            {loading && lastUpdated === null
              ? '—'
              : number(totalRecords)}
          </strong>
          <small>Based on current search and filters</small>
        </div>

        <div>
          <span>RECORDS PER PAGE</span>
          <strong>{PAGE_SIZE}</strong>
          <small>Server-side pagination</small>
        </div>

        <div>
          <span>LAST UPDATED</span>
          <strong className="transactions-updated-value">
            {lastUpdated
              ? lastUpdated.toLocaleTimeString('en-IN')
              : 'Not yet updated'}
          </strong>
          <small>Latest successful API response</small>
        </div>
      </div>

      <div className="transactions-toolbar">
        <div className="transactions-search">
          <Search size={17} />

          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search ID, amount, type, decision..."
            aria-label="Search transactions"
          />

          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              className="icon-button"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div className="transactions-filter-group">
          <select
            value={transactionType}
            onChange={(event) => {
              setTransactionType(event.target.value)
              setPage(0)
            }}
            aria-label="Filter by transaction type"
          >
            <option value="">All transaction types</option>

            {TRANSACTION_TYPES.map((type) => (
              <option key={type} value={type}>
                {type.replace('_', ' ')}
              </option>
            ))}
          </select>

          <select
            value={decision}
            onChange={(event) => {
              setDecision(event.target.value)
              setPage(0)
            }}
            aria-label="Filter by decision"
          >
            <option value="">All decisions</option>

            {DECISIONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              className="secondary-button"
              onClick={clearFilters}
            >
              <RotateCcw size={14} />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="transactions-error" role="alert">
          <AlertTriangle size={17} />
          <span>{error}</span>

          <button
            type="button"
            className="secondary-button"
            onClick={refreshRecords}
          >
            Retry
          </button>
        </div>
      )}

      <div className="transactions-table-panel">
        <div className="transactions-table-heading">
          <div>
            <h3>Transaction Records</h3>
            <p>
              Showing database records with model-generated risk decisions.
            </p>
          </div>

          <span className="transactions-record-count">
            {loading ? 'Loading...' : `${number(totalRecords)} records`}
          </span>
        </div>

        <div className="transactions-table-wrapper">
          <table className="transactions-table">
            <thead>
              <tr>
                <th>TRANSACTION ID</th>
                <th>TYPE</th>
                <th>AMOUNT</th>
                <th>RISK SCORE</th>
                <th>DECISION</th>
                <th>DATE</th>
                <th>ACTION</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="table-empty">
                    <div className="table-loading">
                      <LoaderCircle size={20} className="spin" />
                      Loading transaction records...
                    </div>
                  </td>
                </tr>
              ) : transactions.length > 0 ? (
                transactions.map((transaction) => {
                  const score = Number(
                    transaction.risk_score_percent ??
                    Number(transaction.fraud_score ?? 0) * 100
                  )

                  return (
                    <tr
                      key={transaction.id}
                      className="transaction-clickable-row"
                    >
                      <td>
                        <strong>#{transaction.id}</strong>
                      </td>

                      <td>
                        <span className="transaction-type">
                          {transaction.transaction_type}
                        </span>
                      </td>

                      <td>{currency(transaction.amount)}</td>

                      <td>
                        <strong className="transaction-risk-score">
                          {score.toFixed(2)}%
                        </strong>
                      </td>

                      <td>
                        <DecisionBadge
                          decision={transaction.decision}
                        />
                      </td>

                      <td>
                        {formatDate(transaction.created_at)}
                      </td>

                      <td>
                        <button
                          type="button"
                          className="transaction-view-button"
                          onClick={() => openTransaction(transaction.id)}
                          aria-label={`View transaction ${transaction.id}`}
                        >
                          <Eye size={15} />
                          View
                        </button>
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan="7" className="table-empty">
                    <div className="table-empty-content">
                      <Search size={24} />
                      <strong>
                        {error
                          ? 'Transactions could not be loaded.'
                          : 'No transactions found.'}
                      </strong>
                      <span>
                        {hasFilters
                          ? 'Try changing your search or filters.'
                          : 'No transaction records are currently available.'}
                      </span>

                      {hasFilters && (
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={clearFilters}
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="transactions-pagination">
          <span>
            Showing {number(startRecord)}–{number(endRecord)} of{' '}
            {number(totalRecords)} records
          </span>

          <div className="pagination-controls">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(0, current - 1))}
              disabled={page === 0 || loading}
              aria-label="Previous page"
            >
              <ChevronLeft size={17} />
            </button>

            <span>
              Page {totalPages === 0 ? 0 : page + 1} of {totalPages}
            </span>

            <button
              type="button"
              onClick={() =>
                setPage((current) =>
                  Math.min(Math.max(totalPages - 1, 0), current + 1)
                )
              }
              disabled={
                loading ||
                totalPages === 0 ||
                page >= totalPages - 1
              }
              aria-label="Next page"
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </div>

      <div className="transactions-disclaimer">
        <AlertTriangle size={15} />
        <span>
          FraudLens AI uses the Synthetic PaySim dataset. Flagged
          transactions represent model-generated review decisions, not
          independently confirmed fraud.
        </span>
      </div>

      <TransactionDetailsModal
        transaction={selectedTransaction}
        loading={detailLoading}
        error={detailError}
        onClose={closeTransaction}
      />
    </section>
  )
}

export default TransactionsPanel
