import type { BoardConfig, Side } from '../config';

/**
 * Board geometry derived from BoardConfig. World origin is the board centre,
 * +x right, +y DOWN (screen orientation). The bottom player's back wall is +halfH.
 */
export interface BoardGeometry {
  halfW: number;
  halfH: number;
  r: number;
  dividerHalf: number;      // half thickness of the divider
  slotHalf: number;         // half of the clear opening
  postRadius: number;       // rounded posts at both sides of the slot
  bandOffset: number;       // |y| of each band line
  pegX: number;             // |x| of each band peg
  pegRadius: number;
}

export function makeGeometry(b: BoardConfig): BoardGeometry {
  const dividerHalf = b.dividerThickness / 2;
  return {
    halfW: b.width / 2,
    halfH: b.height / 2,
    r: b.puckRadius,
    dividerHalf,
    slotHalf: b.slotWidth / 2,
    postRadius: dividerHalf,
    bandOffset: b.height / 2 - b.bandInset,
    pegX: b.width / 2 - b.pegInset,
    pegRadius: b.pegRadius,
  };
}

/** Direction (in y) a side shoots towards: bottom shoots up (−y), top shoots down (+y). */
export function forwardSign(side: Side): 1 | -1 {
  return side === 'bottom' ? -1 : 1;
}

export function bandY(g: BoardGeometry, side: Side): number {
  return side === 'bottom' ? g.bandOffset : -g.bandOffset;
}

export function otherSide(side: Side): Side {
  return side === 'bottom' ? 'top' : 'bottom';
}

/**
 * How far a puck's BACK edge sits behind the band line (the band stretch).
 * ≤ 0 means the puck is not touching the band.
 */
export function bandStretch(g: BoardGeometry, side: Side, y: number): number {
  const f = forwardSign(side);
  const depthCentre = (y - bandY(g, side)) * -f; // + = behind the band
  return depthCentre + g.r;
}

/** Centre-y of a puck whose back edge just touches the band. */
export function bandContactY(g: BoardGeometry, side: Side): number {
  return bandY(g, side) + forwardSign(side) * g.r;
}

/** Clamp a point so a puck centred there stays inside the side's own half. */
export function clampToHalf(g: BoardGeometry, side: Side, x: number, y: number, margin = 0.02) {
  const r = g.r + margin;
  const cx = Math.max(-g.halfW + r, Math.min(g.halfW - r, x));
  let cy: number;
  if (side === 'bottom') cy = Math.max(g.dividerHalf + r, Math.min(g.halfH - r, y));
  else cy = Math.min(-g.dividerHalf - r, Math.max(-g.halfH + r, y));
  return { x: cx, y: cy };
}

export function insideBoard(g: BoardGeometry, x: number, y: number, slack = 0.05): boolean {
  return Math.abs(x) <= g.halfW + slack && Math.abs(y) <= g.halfH + slack;
}
