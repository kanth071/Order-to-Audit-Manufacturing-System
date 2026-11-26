/**
 * Exact integer arithmetic helpers for money (paise), percentages (basis points),
 * and inventory quantities (base units: g, ml, piece, packet).
 * Zero floating-point arithmetic is used for money or stock balances.
 */

function roundHalfUp(numerator, denominator) {
  if (denominator === 0) throw new Error('Division by zero');
  const sign = (numerator < 0) !== (denominator < 0) ? -1 : 1;
  const absNum = Math.abs(Math.trunc(numerator));
  const absDen = Math.abs(Math.trunc(denominator));
  return sign * Math.floor((absNum + Math.floor(absDen / 2)) / absDen);
}

/**
 * Convert display quantity (e.g. 40 kg or 10.5 L) to integer base units (40000 g, 10500 ml).
 */
function toBaseUnits(displayQty, displayFactor) {
  const num = Number(displayQty);
  if (!Number.isFinite(num)) throw new Error(`Invalid quantity: ${displayQty}`);
  return Math.round(num * displayFactor);
}

/**
 * Convert integer base units back to display quantity (number for UI/display).
 */
function toDisplayUnits(baseQty, displayFactor) {
  return Number((baseQty / displayFactor).toFixed(3));
}

/**
 * Compute value in paise for a given base_qty and rate_paise_per_display.
 * value = roundHalfUp(qty_base * rate_paise_per_display, display_factor)
 */
function computeValuePaise(qtyBase, ratePaisePerDisplay, displayFactor) {
  return roundHalfUp(qtyBase * ratePaisePerDisplay, displayFactor);
}

/**
 * Compute GST split in integer paise.
 * gstRateBps: 500 = 5.00%, 1200 = 12.00%
 * isInterstate: true -> IGST, false -> CGST (50%) + SGST (50%)
 */
function computeGstPaise(taxablePaise, gstRateBps, isInterstate) {
  const totalGst = roundHalfUp(taxablePaise * gstRateBps, 10000);
  if (isInterstate) {
    return { cgstPaise: 0, sgstPaise: 0, igstPaise: totalGst, totalGstPaise: totalGst };
  }
  const cgstPaise = Math.floor(totalGst / 2);
  const sgstPaise = totalGst - cgstPaise;
  return { cgstPaise, sgstPaise, igstPaise: 0, totalGstPaise: totalGst };
}

/**
 * Compute variance in basis points: ((actual - planned) / planned) * 10000
 * e.g. +5% -> +500 bps; -6% -> -600 bps
 */
function computeVarianceBps(actual, planned) {
  if (planned === 0) return actual === 0 ? 0 : 10000;
  return roundHalfUp((actual - planned) * 10000, planned);
}

function formatPaise(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${sign}₹${rupees.toLocaleString('en-IN')}.${rem}`;
}

function formatBps(bps) {
  const pct = (bps / 100).toFixed(2);
  return `${bps > 0 ? '+' : ''}${pct}%`;
}

module.exports = {
  roundHalfUp,
  toBaseUnits,
  toDisplayUnits,
  computeValuePaise,
  computeGstPaise,
  computeVarianceBps,
  formatPaise,
  formatBps,
};
