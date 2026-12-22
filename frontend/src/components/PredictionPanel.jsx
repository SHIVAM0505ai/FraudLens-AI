import { useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  PlusCircle,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Info,
  FileSpreadsheet,
  Upload,
  Download,
  Trash2,
  RefreshCw,
} from 'lucide-react'
import {
  predictTransaction,
  predictBatchTransactions,
} from '../services/api'
import './PredictionPanel.css'
import PredictionExplanation from './PredictionExplanation'

const INITIAL_FORM = {
  step: '',
  transaction_type: 'TRANSFER',
  amount: '',
  old_balance_orig: '',
  old_balance_dest: '',
}

const TRANSACTION_TYPES = [
  'TRANSFER',
  'CASH_OUT',
  'PAYMENT',
  'CASH_IN',
  'DEBIT',
]

const REQUIRED_COLUMNS = [
  'step',
  'transaction_type',
  'amount',
  'old_balance_orig',
  'old_balance_dest',
]

const MAX_BATCH_SIZE = 500
const MAX_FILE_SIZE = 5 * 1024 * 1024

const currency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))

const numberValue = (value) => {
  if (value === '' || value === null || value === undefined) return NaN
  return Number(value)
}

function getErrorMessage(error) {
  const detail = error?.response?.data?.detail

  if (typeof detail === 'string') return detail

  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        const location = item.loc?.slice(-1)[0]
        return location ? `${location}: ${item.msg}` : item.msg
      })
      .join('; ')
  }

  return error?.message || 'The request failed. Please try again.'
}

function parseCSVLine(line) {
  const values = []
  let current = ''
  let insideQuotes = false

  for (let i = 0; i < line.length; i += 1) {
    const character = line[i]

    if (character === '"') {
      if (insideQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        insideQuotes = !insideQuotes
      }
    } else if (character === ',' && !insideQuotes) {
      values.push(current.trim())
      current = ''
    } else {
      current += character
    }
  }

  if (insideQuotes) {
    throw new Error('CSV contains an unclosed quotation mark.')
  }

  values.push(current.trim())
  return values
}

function parseCSV(text) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')

  if (lines.length < 2) {
    throw new Error('The CSV must contain a header and at least one transaction.')
  }

  const headers = parseCSVLine(lines[0]).map((header) =>
    header.trim().toLowerCase()
  )

  const missing = REQUIRED_COLUMNS.filter(
    (column) => !headers.includes(column)
  )

  if (missing.length) {
    throw new Error(`Missing required columns: ${missing.join(', ')}`)
  }

  const columnIndexes = Object.fromEntries(
    REQUIRED_COLUMNS.map((column) => [
      column,
      headers.indexOf(column),
    ])
  )

  const rows = lines.slice(1)

  if (rows.length > MAX_BATCH_SIZE) {
    throw new Error(
      `Your CSV contains ${rows.length} transactions. The maximum allowed is ${MAX_BATCH_SIZE}.`
    )
  }

  const transactions = []
  const errors = []

  rows.forEach((line, index) => {
    const rowNumber = index + 2

    try {
      const values = parseCSVLine(line)

      const transaction = {
        step: numberValue(values[columnIndexes.step]),
        transaction_type: String(
          values[columnIndexes.transaction_type] || ''
        ).trim().toUpperCase(),
        amount: numberValue(values[columnIndexes.amount]),
        old_balance_orig: numberValue(
          values[columnIndexes.old_balance_orig]
        ),
        old_balance_dest: numberValue(
          values[columnIndexes.old_balance_dest]
        ),
      }

      const rowErrors = []

      if (
        !Number.isInteger(transaction.step) ||
        transaction.step < 1
      ) {
        rowErrors.push('step must be a positive integer')
      }

      if (!TRANSACTION_TYPES.includes(transaction.transaction_type)) {
        rowErrors.push('invalid transaction_type')
      }

      if (!Number.isFinite(transaction.amount) || transaction.amount <= 0) {
        rowErrors.push('amount must be greater than zero')
      }

      if (
        !Number.isFinite(transaction.old_balance_orig) ||
        transaction.old_balance_orig < 0
      ) {
        rowErrors.push('old_balance_orig must be zero or greater')
      }

      if (
        !Number.isFinite(transaction.old_balance_dest) ||
        transaction.old_balance_dest < 0
      ) {
        rowErrors.push('old_balance_dest must be zero or greater')
      }

      if (rowErrors.length) {
        errors.push({
          row: rowNumber,
          message: rowErrors.join('; '),
        })
      } else {
        transactions.push(transaction)
      }
    } catch (error) {
      errors.push({
        row: rowNumber,
        message: error.message,
      })
    }
  })

  return { transactions, errors, totalRows: rows.length }
}

function escapeCSV(value) {
  const text = String(value ?? '')
  return `"${text.replace(/"/g, '""')}"`
}

function downloadCSV(filename, rows) {
  if (!rows.length) return

  const content = rows
    .map((row) => row.map(escapeCSV).join(','))
    .join('\r\n')

  const blob = new Blob(['\uFEFF' + content], {
    type: 'text/csv;charset=utf-8;',
  })

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function PredictionPanel({ onPredictionSaved }) {
  const fileInputRef = useRef(null)

  const [mode, setMode] = useState('single')
  const [form, setForm] = useState(INITIAL_FORM)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  const [fileName, setFileName] = useState('')
  const [batchTransactions, setBatchTransactions] = useState([])
  const [batchErrors, setBatchErrors] = useState([])
  const [batchTotalRows, setBatchTotalRows] = useState(0)
  const [batchResult, setBatchResult] = useState(null)

  const updateField = (event) => {
    const { name, value } = event.target

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }))

    setError('')
  }

  const notifyPredictionSaved = () => {
    if (typeof onPredictionSaved === 'function') {
      onPredictionSaved()
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setResult(null)

    const payload = {
      step: numberValue(form.step),
      transaction_type: form.transaction_type,
      amount: numberValue(form.amount),
      old_balance_orig: numberValue(form.old_balance_orig),
      old_balance_dest: numberValue(form.old_balance_dest),
    }

    if (
      !Number.isInteger(payload.step) ||
      payload.step < 1 ||
      !Number.isFinite(payload.amount) ||
      payload.amount <= 0 ||
      !Number.isFinite(payload.old_balance_orig) ||
      payload.old_balance_orig < 0 ||
      !Number.isFinite(payload.old_balance_dest) ||
      payload.old_balance_dest < 0
    ) {
      setError('Please enter valid transaction details in all fields.')
      return
    }

    setSubmitting(true)

    try {
      const response = await predictTransaction(payload)
      const data = response?.data ?? response
      const prediction = data?.result

      if (
        data?.status !== 'success' ||
        !prediction ||
        data?.saved_to_database !== true
      ) {
        throw new Error(
          'The prediction response was incomplete or the transaction was not confirmed as saved.'
        )
      }

      setResult({
        ...prediction,
        transaction_record_id: data.transaction_record_id,
        transaction: data.transaction || payload,
      })

      notifyPredictionSaved()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSubmitting(false)
    }
  }

  const handleFile = async (file) => {
    setError('')
    setBatchErrors([])
    setBatchResult(null)
    setBatchTransactions([])
    setFileName('')

    if (!file) return

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Please select a CSV file.')
      return
    }

    if (file.size > MAX_FILE_SIZE) {
      setError('The CSV file must be smaller than 5 MB.')
      return
    }

    try {
      const text = await file.text()
      const parsed = parseCSV(text)

      setFileName(file.name)
      setBatchTransactions(parsed.transactions)
      setBatchErrors(parsed.errors)
      setBatchTotalRows(parsed.totalRows)

      if (parsed.errors.length) {
        setError(
          `${parsed.errors.length} invalid row(s) found. Correct the CSV and upload it again. No predictions have been submitted.`
        )
      } else if (!parsed.transactions.length) {
        setError('No valid transaction rows were found in this CSV.')
      }
    } catch (fileError) {
      setError(fileError.message || 'Unable to read this CSV file.')
    }
  }

  const handleBatchSubmit = async () => {
    setError('')
    setBatchResult(null)

    if (!batchTransactions.length) {
      setError('Upload a valid CSV containing at least one transaction.')
      return
    }

    if (batchErrors.length) {
      setError('Correct all invalid CSV rows before submitting the batch.')
      return
    }

    if (batchTransactions.length > MAX_BATCH_SIZE) {
      setError(`A maximum of ${MAX_BATCH_SIZE} transactions is allowed.`)
      return
    }

    setSubmitting(true)

    try {
      const response = await predictBatchTransactions(batchTransactions)
      const data = response?.data ?? response

      if (
        data?.status !== 'success' ||
        data?.saved_to_database !== true ||
        !Array.isArray(data?.results) ||
        data.results.length !== batchTransactions.length
      ) {
        throw new Error(
          'The batch response was incomplete or database saving was not confirmed. Check transaction history before retrying.'
        )
      }

      setBatchResult(data)
      notifyPredictionSaved()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSubmitting(false)
    }
  }

  const clearBatch = () => {
    setFileName('')
    setBatchTransactions([])
    setBatchErrors([])
    setBatchTotalRows(0)
    setBatchResult(null)
    setError('')

    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const exportBatchResults = () => {
    if (!batchResult?.results?.length) return

    const rows = [
      [
        'transaction_record_id',
        'transaction_index',
        'step',
        'transaction_type',
        'amount',
        'old_balance_orig',
        'old_balance_dest',
        'risk_score_percent',
        'prediction',
        'decision',
        'decision_threshold',
        'model',
      ],
      ...batchResult.results.map((item) => [
        item.transaction_record_id,
        item.transaction_index + 1,
        item.transaction?.step,
        item.transaction?.transaction_type,
        item.transaction?.amount,
        item.transaction?.old_balance_orig,
        item.transaction?.old_balance_dest,
        item.result?.risk_score_percent,
        item.result?.prediction,
        item.result?.decision,
        item.result?.decision_threshold,
        item.result?.model,
      ]),
    ]

    downloadCSV('FraudLens_Batch_Prediction_Results.csv', rows)
  }

  const flagged = result?.prediction === 1
  const score = Number(result?.risk_score_percent ?? 0)

  const batchSummary = useMemo(() => {
    const results = batchResult?.results || []

    if (!results.length) return null

    const scores = results.map((item) =>
      Number(item.result?.risk_score_percent ?? 0)
    )

    return {
      averageScore:
        scores.reduce((total, value) => total + value, 0) / scores.length,
      highestScore: Math.max(...scores),
      lowestScore: Math.min(...scores),
    }
  }, [batchResult])

  return (
    <div className="prediction-workspace">
      <section className="prediction-heading">
        <div>
          <div className="prediction-eyebrow">
            <PlusCircle size={14} />
            MODEL INFERENCE
          </div>

          <h2>New Transaction Prediction</h2>

          <p>
            Analyse individual transactions or process multiple transactions
            using the FraudLens AI Random Forest model.
          </p>
        </div>

        <span className="prediction-engine-status">
          <span />
          RANDOM FOREST MODEL
        </span>
      </section>

      <div className="prediction-mode-switch">
        <button
          type="button"
          className={mode === 'single' ? 'active' : ''}
          onClick={() => {
            setMode('single')
            setError('')
          }}
          disabled={submitting}
        >
          <Shield size={16} />
          Single Prediction
        </button>

        <button
          type="button"
          className={mode === 'batch' ? 'active' : ''}
          onClick={() => {
            setMode('batch')
            setError('')
          }}
          disabled={submitting}
        >
          <FileSpreadsheet size={16} />
          Batch Prediction
        </button>
      </div>

      {mode === 'single' ? (
        <>
          <div className="prediction-layout">
            <section className="prediction-form-card">
              <div className="prediction-card-heading">
                <div>
                  <h3>Transaction details</h3>
                  <p>
                    Enter the information available before transaction approval.
                  </p>
                </div>
                <PlusCircle size={20} />
              </div>

              {error && (
                <div className="prediction-error" role="alert">
                  <AlertTriangle size={17} />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit}>
                <div className="prediction-form-grid">
                  <label className="prediction-field">
                    <span>Transaction step</span>
                    <input
                      type="number"
                      name="step"
                      min="1"
                      step="1"
                      placeholder="e.g. 101"
                      value={form.step}
                      onChange={updateField}
                      required
                      disabled={submitting}
                    />
                    <small>
                      Positive integer representing the simulation step.
                    </small>
                  </label>

                  <label className="prediction-field">
                    <span>Transaction type</span>
                    <select
                      name="transaction_type"
                      value={form.transaction_type}
                      onChange={updateField}
                      disabled={submitting}
                    >
                      {TRANSACTION_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                    <small>Select the transaction category.</small>
                  </label>

                  <label className="prediction-field">
                    <span>Transaction amount (â‚¹)</span>
                    <input
                      type="number"
                      name="amount"
                      min="0.01"
                      step="any"
                      placeholder="e.g. 500000"
                      value={form.amount}
                      onChange={updateField}
                      required
                      disabled={submitting}
                    />
                    <small>Amount involved in the transaction.</small>
                  </label>

                  <label className="prediction-field">
                    <span>Sender's old balance (â‚¹)</span>
                    <input
                      type="number"
                      name="old_balance_orig"
                      min="0"
                      step="any"
                      placeholder="e.g. 500000"
                      value={form.old_balance_orig}
                      onChange={updateField}
                      required
                      disabled={submitting}
                    />
                    <small>Sender balance before the transaction.</small>
                  </label>

                  <label className="prediction-field prediction-field-full">
                    <span>Receiver's old balance (â‚¹)</span>
                    <input
                      type="number"
                      name="old_balance_dest"
                      min="0"
                      step="any"
                      placeholder="e.g. 0"
                      value={form.old_balance_dest}
                      onChange={updateField}
                      required
                      disabled={submitting}
                    />
                    <small>Receiver balance before the transaction.</small>
                  </label>
                </div>

                <div className="prediction-form-actions">
                  <button
                    type="button"
                    className="prediction-reset-button"
                    disabled={submitting}
                    onClick={() => {
                      setForm(INITIAL_FORM)
                      setError('')
                      setResult(null)
                    }}
                  >
                    Reset form
                  </button>

                  <button
                    type="submit"
                    className="prediction-submit-button"
                    disabled={submitting}
                  >
                    {submitting ? (
                      <>
                        <LoaderCircle
                          size={17}
                          className="prediction-spin"
                        />
                        Analysing transaction...
                      </>
                    ) : (
                      <>
                        <Shield size={17} />
                        Run fraud detection
                      </>
                    )}
                  </button>
                </div>
              </form>
            </section>

            <aside className="prediction-information-card">
              <div className="prediction-info-icon">
                <Info size={21} />
              </div>

              <h3>How prediction works</h3>

              <p>
                FraudLens AI evaluates submitted transaction information using
                its trained Random Forest model and configured decision threshold.
              </p>

              {[
                ['01', 'Input validation', 'Transaction values are checked before submission.'],
                ['02', 'Model inference', 'The backend executes the trained model.'],
                ['03', 'Database recording', 'Successful predictions are stored in PostgreSQL.'],
              ].map(([number, heading, description]) => (
                <div className="prediction-info-item" key={number}>
                  <span>{number}</span>
                  <div>
                    <strong>{heading}</strong>
                    <small>{description}</small>
                  </div>
                </div>
              ))}

              <div className="prediction-info-note">
                Model scores are not calibrated real-world fraud probabilities.
                A flagged transaction requires investigation and is not
                confirmed fraud.
              </div>
            </aside>
          </div>

          {result && (
            <section className="prediction-result-card">
              <div className="prediction-result-header">
                <div>
                  <span className="prediction-result-eyebrow">
                    PREDICTION COMPLETED
                  </span>
                  <h3>Model assessment result</h3>
                  <p>
                    Transaction #{result.transaction_record_id} saved successfully.
                  </p>
                </div>

                <span className="prediction-saved-status">
                  <CheckCircle2 size={15} />
                  SAVED TO DATABASE
                </span>
              </div>

              <div
                className={`prediction-decision ${
                  flagged
                    ? 'prediction-flagged'
                    : 'prediction-not-flagged'
                }`}
              >
                {flagged ? (
                  <ShieldAlert size={27} />
                ) : (
                  <ShieldCheck size={27} />
                )}

                <div>
                  <strong>
                    {flagged ? 'Flagged for review' : 'Not flagged'}
                  </strong>
                  <span>{result.decision}</span>
                </div>
              </div>

              <div className="prediction-result-grid">
                <div className="prediction-result-metric">
                  <span>MODEL SCORE</span>
                  <strong>{score.toFixed(2)}%</strong>
                  <div className="prediction-score-track">
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(0, score))}%`,
                      }}
                    />
                  </div>
                  <small>Model output score, not calibrated probability.</small>
                </div>

                <div className="prediction-result-metric">
                  <span>DECISION THRESHOLD</span>
                  <strong>
                    {(Number(result.decision_threshold) * 100).toFixed(2)}%
                  </strong>
                  <small>Configured model decision boundary.</small>
                </div>

                <div className="prediction-result-metric">
                  <span>TRANSACTION AMOUNT</span>
                  <strong>{currency(result.transaction?.amount)}</strong>
                  <small>{result.transaction?.transaction_type}</small>
                </div>
              </div>

              <PredictionExplanation explanation={result.explanation} />

              <div className="prediction-result-details">
                <div>
                  <span>Model</span>
                  <strong>{result.model || 'â€”'}</strong>
                </div>
                <div>
                  <span>Experiment</span>
                  <strong>{result.experiment || 'â€”'}</strong>
                </div>
                <div>
                  <span>Dataset</span>
                  <strong>{result.dataset || 'â€”'}</strong>
                </div>
                <div>
                  <span>Record ID</span>
                  <strong>#{result.transaction_record_id}</strong>
                </div>
              </div>

              <div className="prediction-result-footer">
                <CheckCircle2 size={16} />
                Dashboard statistics will refresh automatically. The new
                transaction will appear in transaction history.
              </div>
            </section>
          )}
        </>
      ) : (
        <section className="prediction-batch-card">
          <div className="prediction-card-heading">
            <div>
              <h3>Batch transaction analysis</h3>
              <p>
                Upload a CSV, validate the transactions, preview the data,
                and submit them together for fraud detection.
              </p>
            </div>
            <FileSpreadsheet size={22} />
          </div>

          <div className="prediction-batch-limits">
            <div>
              <strong>500</strong>
              <span>Maximum transactions</span>
            </div>
            <div>
              <strong>5 MB</strong>
              <span>Maximum CSV file size</span>
            </div>
            <div>
              <strong>5</strong>
              <span>Supported transaction types</span>
            </div>
          </div>

          {error && (
            <div className="prediction-error" role="alert">
              <AlertTriangle size={17} />
              <span>{error}</span>
            </div>
          )}

          <div
            className="prediction-upload-area"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault()
              handleFile(event.dataTransfer.files?.[0])
            }}
          >
            <div className="prediction-upload-icon">
              <Upload size={25} />
            </div>

            <h3>Upload transaction CSV</h3>
            <p>Choose a CSV file or drag and drop it here.</p>

            <button
              type="button"
              className="prediction-submit-button"
              onClick={() => fileInputRef.current?.click()}
              disabled={submitting}
            >
              <Upload size={16} />
              Choose CSV file
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              hidden
              disabled={submitting}
              onChange={(event) => handleFile(event.target.files?.[0])}
            />

            <small>
              Required columns: step, transaction_type, amount,
              old_balance_orig, old_balance_dest
            </small>
          </div>

          {fileName && (
            <div className="prediction-file-info">
              <FileSpreadsheet size={19} />
              <div>
                <strong>{fileName}</strong>
                <small>
                  {batchTotalRows} CSV row(s) detected Â·{' '}
                  {batchTransactions.length} valid row(s)
                </small>
              </div>
              <button
                type="button"
                title="Remove CSV"
                onClick={clearBatch}
                disabled={submitting}
              >
                <Trash2 size={17} />
              </button>
            </div>
          )}

          {batchErrors.length > 0 && (
            <div className="prediction-validation-panel">
              <h4>
                <AlertTriangle size={16} />
                CSV validation errors ({batchErrors.length})
              </h4>
              {batchErrors.slice(0, 12).map((item) => (
                <p key={`${item.row}-${item.message}`}>
                  <strong>Row {item.row}:</strong> {item.message}
                </p>
              ))}
              {batchErrors.length > 12 && (
                <small>
                  And {batchErrors.length - 12} more validation error(s).
                </small>
              )}
            </div>
          )}

          {batchTransactions.length > 0 && (
            <div className="prediction-batch-preview">
              <div className="prediction-batch-section-heading">
                <div>
                  <h3>Transaction preview</h3>
                  <p>
                    Showing up to 10 of {batchTransactions.length} valid rows.
                  </p>
                </div>
                <span className="prediction-valid-badge">
                  <CheckCircle2 size={14} />
                  VALIDATED
                </span>
              </div>

              <div className="prediction-batch-table-wrap">
                <table className="prediction-batch-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>STEP</th>
                      <th>TYPE</th>
                      <th>AMOUNT</th>
                      <th>SENDER BALANCE</th>
                      <th>RECEIVER BALANCE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchTransactions.slice(0, 10).map((item, index) => (
                      <tr key={index}>
                        <td>{index + 1}</td>
                        <td>{item.step}</td>
                        <td>{item.transaction_type}</td>
                        <td>{currency(item.amount)}</td>
                        <td>{currency(item.old_balance_orig)}</td>
                        <td>{currency(item.old_balance_dest)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="prediction-batch-actions">
                <button
                  type="button"
                  className="prediction-reset-button"
                  onClick={clearBatch}
                  disabled={submitting}
                >
                  <RefreshCw size={15} />
                  Clear upload
                </button>

                <button
                  type="button"
                  className="prediction-submit-button"
                  onClick={handleBatchSubmit}
                  disabled={
                    submitting ||
                    batchErrors.length > 0 ||
                    batchTransactions.length === 0
                  }
                >
                  {submitting ? (
                    <>
                      <LoaderCircle
                        size={17}
                        className="prediction-spin"
                      />
                      Processing batch...
                    </>
                  ) : (
                    <>
                      <Shield size={17} />
                      Analyse {batchTransactions.length} transactions
                    </>
                  )}
                </button>
              </div>

              <p className="prediction-batch-warning">
                Submitting this batch creates permanent transaction records
                in PostgreSQL. Review the preview before proceeding.
              </p>
            </div>
          )}

          {batchResult && (
            <section className="prediction-batch-results">
              <div className="prediction-result-header">
                <div>
                  <span className="prediction-result-eyebrow">
                    BATCH COMPLETED
                  </span>
                  <h3>Batch assessment results</h3>
                  <p>
                    {batchResult.total_transactions} transactions processed
                    and saved successfully.
                  </p>
                </div>

                <span className="prediction-saved-status">
                  <CheckCircle2 size={15} />
                  SAVED TO DATABASE
                </span>
              </div>

              <div className="prediction-batch-summary">
                <div>
                  <span>TOTAL PROCESSED</span>
                  <strong>{batchResult.total_transactions}</strong>
                </div>
                <div>
                  <span>REQUIRES REVIEW</span>
                  <strong className="prediction-summary-flagged">
                    {batchResult.flagged_transactions}
                  </strong>
                </div>
                <div>
                  <span>NOT FLAGGED</span>
                  <strong className="prediction-summary-safe">
                    {batchResult.not_flagged_transactions}
                  </strong>
                </div>
                <div>
                  <span>AVERAGE MODEL SCORE</span>
                  <strong>
                    {batchSummary?.averageScore.toFixed(2)}%
                  </strong>
                </div>
              </div>

              <div className="prediction-batch-section-heading">
                <div>
                  <h3>Individual prediction results</h3>
                  <p>
                    Database record IDs and model-generated decisions.
                  </p>
                </div>
                <button
                  type="button"
                  className="prediction-export-button"
                  onClick={exportBatchResults}
                >
                  <Download size={15} />
                  Export CSV
                </button>
              </div>

              <div className="prediction-batch-table-wrap">
                <table className="prediction-batch-table">
                  <thead>
                    <tr>
                      <th>RECORD ID</th>
                      <th>TYPE</th>
                      <th>AMOUNT</th>
                      <th>RISK SCORE</th>
                      <th>DECISION</th>
                      <th>MODEL EXPLANATION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchResult.results.map((item) => {
                      const itemFlagged = item.result?.prediction === 1
                      const itemScore = Number(
                        item.result?.risk_score_percent ?? 0
                      )

                      return (
                        <tr key={item.transaction_record_id}>
                          <td>#{item.transaction_record_id}</td>
                          <td>{item.transaction?.transaction_type}</td>
                          <td>{currency(item.transaction?.amount)}</td>
                          <td>{itemScore.toFixed(2)}%</td>
                          <td>
                            <span
                              className={
                                itemFlagged
                                  ? 'prediction-table-flagged'
                                  : 'prediction-table-safe'
                              }
                            >
                              {itemFlagged
                                ? 'REQUIRES REVIEW'
                                : 'NOT FLAGGED'}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div className="prediction-result-footer">
                <CheckCircle2 size={16} />
                All batch results were confirmed as saved by the backend.
                View the Transactions page to investigate individual records.
              </div>
            </section>
          )}
        </section>
      )}

      <div className="prediction-info-note prediction-global-note">
        FraudLens AI provides model-generated risk assessments, not confirmed
        fraud determinations. Model scores are not calibrated real-world
        probabilities. Flagged transactions require investigation.
      </div>
    </div>
  )
}

export default PredictionPanel
