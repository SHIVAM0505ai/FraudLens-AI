import './PredictionExplanation.css'

function FactorList({ title, factors, direction }) {
  if (!factors?.length) return null

  return (
    <div className={`explanation-factor-group ${direction}`}>
      <h4>{title}</h4>
      {factors.map((factor) => (
        <div className="explanation-factor" key={factor.feature}>
          <div className="explanation-factor-heading">
            <strong>{factor.label}</strong>
            <span>
              {factor.contribution_percent > 0 ? '+' : ''}
              {factor.contribution_percent.toFixed(2)}%
            </span>
          </div>
          <p>{factor.description}</p>
        </div>
      ))}
    </div>
  )
}

function PredictionExplanation({ explanation, compact = false }) {
  if (!explanation || explanation.status !== 'available') {
    return (
      <section className={`prediction-explanation ${compact ? 'compact' : ''}`}>
        <div className="explanation-heading">
          <div>
            <span className="explanation-eyebrow">MODEL EXPLAINABILITY</span>
            <h3>AI explanation</h3>
          </div>
        </div>
        <p className="explanation-unavailable">
          {explanation?.note || 'An explanation is not available for this prediction.'}
        </p>
      </section>
    )
  }

  return (
    <section className={`prediction-explanation ${compact ? 'compact' : ''}`}>
      <div className="explanation-heading">
        <div>
          <span className="explanation-eyebrow">MODEL EXPLAINABILITY</span>
          <h3>Why did the model make this assessment?</h3>
          <p>SHAP-based explanation of this individual prediction.</p>
        </div>
        <span className="explanation-method">SHAP</span>
      </div>

      {!compact && (
        <div className="explanation-baseline">
          <div>
            <span>BASELINE SCORE</span>
            <strong>{Number(explanation.base_value_percent).toFixed(2)}%</strong>
          </div>
          <div>
            <span>RECONSTRUCTED SCORE</span>
            <strong>{Number(explanation.reconstructed_score_percent).toFixed(2)}%</strong>
          </div>
        </div>
      )}

      <div className="explanation-factor-columns">
        <FactorList
          title="Factors increasing the model score"
          factors={explanation.positive_factors}
          direction="positive"
        />
        <FactorList
          title="Factors decreasing the model score"
          factors={explanation.negative_factors}
          direction="negative"
        />
      </div>

      {!explanation.positive_factors?.length &&
        !explanation.negative_factors?.length && (
          <p className="explanation-unavailable">
            No material feature contributions were identified.
          </p>
        )}

      {!compact && (
        <p className="explanation-disclaimer">
          {explanation.note}
        </p>
      )}
    </section>
  )
}

export default PredictionExplanation
