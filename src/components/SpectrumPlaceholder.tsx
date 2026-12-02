const PLACEHOLDER_BARS = 16;

// Static, obviously inactive placeholder. No audio access and no fake animation.
export function SpectrumPlaceholder() {
  return (
    <div className="spectrum" aria-label="Spectrum placeholder">
      <div className="spectrum-bars" aria-hidden="true">
        {Array.from({ length: PLACEHOLDER_BARS }, (_, i) => (
          <span key={i} className="spectrum-bar" />
        ))}
      </div>
      <p className="spectrum-text">Waiting for mixer spectrum/meter data</p>
    </div>
  );
}
