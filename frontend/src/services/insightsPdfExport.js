/**
 * Pure-JS PDF 1.4 generator for the full 6-tab Insights Report.
 * Zero external dependencies; renders vector radar chart, 2D mini-board
 * snapshots, clickable URI link annotations, and human-friendly coaching prose.
 */

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN_X = 44;
const TOP_Y = 792;
const BOTTOM_Y = 56;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

function toPdfAscii(input) {
  return String(input ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u00b7/g, '|')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u03c3/g, 'sigma')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfText(str) {
  return toPdfAscii(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLine(text, maxChars = 88) {
  const clean = toPdfAscii(text);
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatConfidenceLabel(status, gameCount) {
  const n = Number(gameCount) || 0;
  if (status === 'full_ml') {
    return n >= 15 ? `High (${n} games)` : `Moderate (${n} games)`;
  }
  if (status === 'weak_separation') {
    return `Balanced Play (${n} games - no single dominant flaw)`;
  }
  if (status === 'descriptive_only') {
    return `Early Snapshot (${n} games - analyze 5+ for pattern clustering)`;
  }
  return `Preliminary (${n} games)`;
}

function parseFenBoard(fen) {
  const placement = String(fen || '').split(' ')[0];
  if (!placement) return null;
  const ranks = placement.split('/');
  if (ranks.length !== 8) return null;
  const grid = [];
  for (const rankStr of ranks) {
    const row = [];
    for (const ch of rankStr) {
      if (/[1-8]/.test(ch)) {
        for (let k = 0; k < Number(ch); k++) row.push(null);
      } else {
        row.push(ch);
      }
    }
    if (row.length !== 8) return null;
    grid.push(row);
  }
  return grid;
}

class PdfDocBuilder {
  constructor() {
    this.pages = [{ ops: [], annots: [] }];
    this.y = TOP_Y;
  }

  currentPage() {
    return this.pages[this.pages.length - 1];
  }

  ensureSpace(neededHeight = 20) {
    if (this.y - neededHeight < BOTTOM_Y) {
      this.pages.push({ ops: [], annots: [] });
      this.y = TOP_Y;
    }
  }

  drawText(text, { x = MARGIN_X, y = this.y, size = 10, bold = false, color = '0.12 0.12 0.14' } = {}) {
    const font = bold ? '/F2' : '/F1';
    this.currentPage().ops.push(
      `BT ${font} ${size} Tf ${color} rg 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${escapePdfText(text)}) Tj ET`
    );
  }

  drawRule(color = '0.82 0.84 0.86', width = 0.75) {
    this.currentPage().ops.push(
      `${color} RG ${width} w ${MARGIN_X} ${this.y.toFixed(1)} m ${(PAGE_W - MARGIN_X).toFixed(1)} ${this.y.toFixed(1)} l S`
    );
  }

  addLinkRect({ x, y, w, h, uri }) {
    if (!uri) return;
    this.currentPage().annots.push({
      rect: [x, y, x + w, y + h],
      uri
    });
  }

  addTitle(title, subtitle) {
    this.ensureSpace(48);
    this.drawText(title, { size: 17, bold: true, color: '0.07 0.07 0.09' });
    this.y -= 17;
    if (subtitle) {
      this.drawText(subtitle, { size: 9.2, color: '0.35 0.37 0.40' });
      this.y -= 12;
    }
    this.drawRule('0.85 0.62 0.10', 1.4);
    this.y -= 16;
  }

  addSection(title) {
    this.ensureSpace(34);
    this.y -= 6;
    this.drawText(title.toUpperCase(), { size: 10.5, bold: true, color: '0.10 0.10 0.12' });
    this.y -= 6;
    this.drawRule('0.85 0.85 0.87', 0.75);
    this.y -= 14;
  }

  addKeyValue(label, value) {
    this.ensureSpace(15);
    this.drawText(`${label}:`, { size: 9.5, bold: true, color: '0.20 0.22 0.25' });
    const wrapped = wrapLine(String(value ?? 'N/A'), 64);
    for (let i = 0; i < wrapped.length; i++) {
      if (i > 0) this.ensureSpace(13);
      this.drawText(wrapped[i], { x: MARGIN_X + 168, size: 9.5, color: '0.12 0.12 0.14' });
      this.y -= 13;
    }
  }

  addParagraph(text, { indent = 0, size = 9.5, color = '0.18 0.20 0.22', uri = null } = {}) {
    const lines = wrapLine(text, Math.max(40, Math.floor((CONTENT_W - indent) / 5.3)));
    for (let i = 0; i < lines.length; i++) {
      this.ensureSpace(13);
      const lineY = this.y;
      this.drawText(lines[i], { x: MARGIN_X + indent, y: lineY, size, color });
      if (uri && i === 0) {
        this.addLinkRect({
          x: MARGIN_X + indent,
          y: lineY - 2,
          w: Math.min(CONTENT_W - indent, lines[i].length * 5.2),
          h: 12,
          uri
        });
      }
      this.y -= 13;
    }
  }

  addTableRow(cols, widths, { bold = false } = {}) {
    this.ensureSpace(15);
    let cursorX = MARGIN_X;
    for (let i = 0; i < cols.length; i++) {
      const maxChars = Math.max(4, Math.floor((widths[i] - 6) / 5.1));
      const cell = toPdfAscii(cols[i]).slice(0, maxChars);
      this.drawText(cell, {
        x: cursorX,
        size: 8.6,
        bold,
        color: bold ? '0.10 0.10 0.12' : '0.20 0.22 0.25'
      });
      cursorX += widths[i];
    }
    this.y -= 13;
  }

  /**
   * Draws a 5-axis vector Radar/Spider chart for Category Scores.
   */
  drawCategoryRadarChart(axes = []) {
    const chartH = 148;
    this.ensureSpace(chartH + 10);
    const cx = MARGIN_X + 110;
    const cy = this.y - 72;
    const maxR = 52;
    const ops = this.currentPage().ops;
    const n = axes.length;

    // Concentric pentagon grid rings (33%, 66%, 100%)
    for (const frac of [0.33, 0.66, 1]) {
      const r = maxR * frac;
      const pts = axes.map((_, i) => {
        const angle = (Math.PI / 2) - (i * 2 * Math.PI) / n;
        return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
      });
      const path = pts
        .map((p, idx) => `${p[0].toFixed(1)} ${p[1].toFixed(1)} ${idx === 0 ? 'm' : 'l'}`)
        .join(' ') + ' h S';
      ops.push(`0.84 0.86 0.88 RG 0.6 w ${path}`);
    }

    // Axis spokes & labels
    for (let i = 0; i < n; i++) {
      const angle = (Math.PI / 2) - (i * 2 * Math.PI) / n;
      const ex = cx + maxR * Math.cos(angle);
      const ey = cy + maxR * Math.sin(angle);
      ops.push(`0.84 0.86 0.88 RG 0.6 w ${cx.toFixed(1)} ${cy.toFixed(1)} m ${ex.toFixed(1)} ${ey.toFixed(1)} l S`);

      const lx = cx + (maxR + 14) * Math.cos(angle) - (Math.cos(angle) < -0.2 ? 38 : Math.cos(angle) > 0.2 ? 0 : 18);
      const ly = cy + (maxR + 11) * Math.sin(angle) - 3;
      const valText = axes[i].value != null ? `${axes[i].label} (${axes[i].value})` : `${axes[i].label} (N/A)`;
      this.drawText(valText, { x: lx, y: ly, size: 7.8, bold: true, color: '0.20 0.22 0.25' });
    }

    // Data polygon
    const polyPts = axes.map((ax, i) => {
      const val = ax.value != null ? Math.max(0, Math.min(100, ax.value)) : 0;
      const r = maxR * (val / 100);
      const angle = (Math.PI / 2) - (i * 2 * Math.PI) / n;
      return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
    });
    const polyPath = polyPts
      .map((p, idx) => `${p[0].toFixed(1)} ${p[1].toFixed(1)} ${idx === 0 ? 'm' : 'l'}`)
      .join(' ') + ' h';
    ops.push(`0.92 0.72 0.18 rg 0.85 0.60 0.08 RG 1.4 w ${polyPath} B`);

    // Legend / Summary on the right side of the radar chart
    let ry = this.y - 18;
    this.drawText('Skill Profile (Heuristic /100)', { x: MARGIN_X + 245, y: ry, size: 9.5, bold: true, color: '0.12 0.12 0.14' });
    ry -= 15;
    for (const ax of axes) {
      const scoreTxt = ax.value != null ? `${ax.value}/100` : 'N/A (needs [%clk] PGN)';
      this.drawText(`${ax.label}: ${scoreTxt}`, { x: MARGIN_X + 245, y: ry, size: 8.8, color: '0.25 0.27 0.30' });
      ry -= 13;
    }

    this.y -= chartH;
  }

  /**
   * Draws a compact 2D vector chessboard snapshot next to descriptive text + clickable link.
   */
  drawMiniBoardRow({ fen, side = 'white', lines = [], linkUri = null, linkLabel = 'Open in Board ->' }) {
    const boardSize = 68;
    const rowH = Math.max(boardSize + 8, lines.length * 13 + 22);
    this.ensureSpace(rowH);

    const bx = MARGIN_X;
    const byTop = this.y;
    const sq = boardSize / 8;
    const grid = parseFenBoard(fen);
    const ops = this.currentPage().ops;
    const flip = side === 'black';

    if (grid) {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const isDark = (r + c) % 2 === 1;
          const sx = bx + c * sq;
          const sy = byTop - (r + 1) * sq;
          const fill = isDark ? '0.29 0.45 0.60' : '0.92 0.91 0.82'; // Steel-Blue theme
          ops.push(`${fill} rg ${sx.toFixed(1)} ${sy.toFixed(1)} ${sq.toFixed(1)} ${sq.toFixed(1)} re f`);

          const fenR = flip ? 7 - r : r;
          const fenC = flip ? 7 - c : c;
          const piece = grid[fenR][fenC];
          if (piece) {
            const isWhitePiece = piece === piece.toUpperCase();
            const label = piece.toUpperCase();
            this.drawText(label, {
              x: sx + sq * 0.25,
              y: sy + sq * 0.22,
              size: 6.4,
              bold: true,
              color: isWhitePiece ? '0.99 0.99 0.99' : '0.10 0.10 0.12'
            });
          }
        }
      }
      ops.push(`0.35 0.37 0.40 RG 0.6 w ${bx} ${(byTop - boardSize).toFixed(1)} ${boardSize} ${boardSize} re S`);
    }

    let textY = byTop - 10;
    const textX = bx + boardSize + 14;
    for (let i = 0; i < lines.length; i++) {
      this.drawText(lines[i], {
        x: textX,
        y: textY,
        size: i === 0 ? 9.5 : 8.6,
        bold: i === 0,
        color: i === 0 ? '0.10 0.10 0.12' : '0.28 0.30 0.33'
      });
      textY -= 13;
    }

    if (linkUri) {
      this.drawText(linkLabel, {
        x: textX,
        y: textY,
        size: 8.6,
        bold: true,
        color: '0.06 0.45 0.32'
      });
      this.addLinkRect({
        x: textX,
        y: textY - 2,
        w: 110,
        h: 12,
        uri: linkUri
      });
    }

    this.y -= rowH;
  }

  buildBytes() {
    const totalPages = this.pages.length;
    const objects = [];

    // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold
    let nextId = 5;
    const pageObjNums = [];
    const contentObjNums = [];
    const annotObjNumsList = [];

    for (let i = 0; i < totalPages; i++) {
      pageObjNums.push(nextId++);
      contentObjNums.push(nextId++);
      const annotIds = this.pages[i].annots.map(() => nextId++);
      annotObjNumsList.push(annotIds);
    }

    objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
    objects.push(
      `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`
    );
    objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
    objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);

    for (let i = 0; i < totalPages; i++) {
      const page = this.pages[i];
      const ops = [...page.ops];
      ops.push(
        `BT /F1 8 Tf 0.45 0.47 0.50 rg 1 0 0 1 ${MARGIN_X} 28 Tm (Chess Wizards Coach Report - Page ${i + 1} of ${totalPages}) Tj ET`
      );
      const stream = ops.join('\n') + '\n';
      const pNum = pageObjNums[i];
      const cNum = contentObjNums[i];
      const annotIds = annotObjNumsList[i];
      const annotsEntry = annotIds.length > 0
        ? ` /Annots [${annotIds.map((id) => `${id} 0 R`).join(' ')}]`
        : '';

      objects.push(
        `${pNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >>${annotsEntry} /Contents ${cNum} 0 R >>\nendobj\n`
      );
      objects.push(
        `${cNum} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`
      );

      page.annots.forEach((annot, idx) => {
        const aId = annotIds[idx];
        const rectStr = annot.rect.map((v) => v.toFixed(1)).join(' ');
        const safeUri = escapePdfText(annot.uri);
        objects.push(
          `${aId} 0 obj\n<< /Type /Annot /Subtype /Link /Rect [${rectStr}] /Border [0 0 0] /A << /S /URI /URI (${safeUri}) >> >>\nendobj\n`
        );
      });
    }

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objects) {
      offsets.push(pdf.length);
      pdf += obj;
    }

    const xrefStart = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += `0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

    return new TextEncoder().encode(pdf);
  }
}

export function buildInsightsPdfBytes({ profile, username = '', appOrigin = '' } = {}) {
  const doc = new PdfDocBuilder();
  const sampleStats = profile?.sampleStats || {};
  const desc = profile?.descriptive || {};
  const a = desc.analytics || {};
  const overview = a.overview || {};
  const blunders = a.blunders || {};
  const tactics = a.tactics || {};
  const conv = a.conversion || {};
  const clock = a.clock || {};
  const openings = a.openings || {};
  const clustering = profile?.clustering || null;
  const recommendations = profile?.recommendations || null;

  const baseOrigin = String(appOrigin || '').replace(/\/+$/, '');
  const displayUser = String(username || profile?.usernameKey || 'All Players').trim() || 'All Players';
  const generatedDate = new Date().toISOString().slice(0, 10);
  const confidenceLabel = formatConfidenceLabel(profile?.status, sampleStats.validGamesCount);

  doc.addTitle(
    'Chess Wizards - Player Insights & Coaching Report',
    `Player: ${displayUser} | Date: ${generatedDate} | Analysis Confidence: ${confidenceLabel}`
  );

  if (!desc || profile?.status === 'insufficient_data') {
    doc.addSection('Sample Summary');
    doc.addParagraph(
      profile?.message || 'Analyze at least 3 unique games matching your player name to generate the full Insights report.'
    );
    return doc.buildBytes();
  }

  // 1. Overview & Radar Chart
  doc.addSection('1. Overview & Skill Profile');
  const wdl = overview.wdl || { wins: 0, draws: 0, losses: 0 };
  doc.addKeyValue('Estimated Game Rating', overview.averageGameRating ?? desc.averageGameRating ?? 'N/A');
  doc.addKeyValue('Overall Win Rate', overview.overallWinRate != null ? `${overview.overallWinRate}% (${wdl.wins}W / ${wdl.draws}D / ${wdl.losses}L)` : 'N/A');
  doc.addKeyValue('Overall Accuracy', desc.overallAccuracy != null ? `${desc.overallAccuracy}%` : 'N/A');
  doc.addKeyValue(
    'Phase Accuracies',
    `Opening: ${desc.phaseAccuracies?.opening != null ? `${Math.round(desc.phaseAccuracies.opening * 10) / 10}%` : 'N/A'} | Middlegame: ${desc.phaseAccuracies?.middlegame != null ? `${Math.round(desc.phaseAccuracies.middlegame * 10) / 10}%` : 'N/A'} | Endgame: ${desc.phaseAccuracies?.endgame != null ? `${Math.round(desc.phaseAccuracies.endgame * 10) / 10}%` : 'N/A'}`
  );

  const cat = overview.categoryEstimates || {};
  doc.drawCategoryRadarChart([
    { label: 'Openings', value: cat.openings },
    { label: 'Blunders', value: cat.blunders },
    { label: 'Tactics', value: cat.tactics },
    { label: 'Conversion', value: cat.conversion },
    { label: 'Clock', value: cat.clock }
  ]);

  // Coaching Focus Areas (human-friendly cluster summaries, no raw ML jargon)
  if (clustering?.clusters?.length > 0) {
    doc.addSection('Key Coaching Focus Areas');
    for (const cl of clustering.clusters) {
      const smallFlag = (cl.gameCount || 0) < 5 ? ' [Small sample < 5g]' : '';
      doc.addParagraph(`- ${cl.label} (${cl.gameCount} games${smallFlag}): ${cl.summary}`);
    }
  }

  // 2. Blunders & Clickable Mini-Board Snapshots
  doc.addSection('2. Blunders & Worst Moves');
  doc.addKeyValue('Blunders Per Game', `${blunders.blundersPerGame ?? 0} (${blunders.totalBlunders ?? 0} total)`);
  const gq = blunders.gameQuality || {};
  doc.addKeyValue('Game Quality', `Spotless: ${gq.spotless || 0} | Clean: ${gq.clean || 0} | Had Blunder: ${gq.hadBlunder || 0} | Thrown by 1 Move: ${gq.thrownByOne || 0}`);
  const br = blunders.reasons || {};
  doc.addKeyValue('Why You Blunder', `Hung Piece: ${br.hungPiece || 0} | Missed/Allowed Tactic: ${br.missedOrAllowedTactic || 0} | Missed Mate: ${br.missedMate || 0} | Endgame Error: ${br.endgameError || 0} | Other: ${br.other || 0}`);
  const bp = blunders.byPhase || {};
  doc.addKeyValue('When Blunders Happen', `Opening: ${bp.opening || 0} | Middlegame: ${bp.middlegame || 0} | Endgame: ${bp.endgame || 0}`);

  if (Array.isArray(blunders.worstMoves) && blunders.worstMoves.length > 0) {
    doc.y -= 4;
    doc.addParagraph('Worst Moves (click to review in Analysis Board):', { size: 9.5 });
    for (const wm of blunders.worstMoves.slice(0, 4)) {
      const prefix = wm.side === 'black' ? `${wm.moveNumber}...` : `${wm.moveNumber}.`;
      const reviewUri = wm.gameId && baseOrigin
        ? `${baseOrigin}/analysis/${wm.gameId}?ply=${wm.ply ?? 0}`
        : null;
      doc.drawMiniBoardRow({
        fen: wm.fen,
        side: wm.side,
        lines: [
          `${prefix} ${wm.san}${wm.bestSan ? ` (Best: ${wm.bestSan})` : ''} | -${wm.cpLoss} cp`,
          `vs. ${wm.opponent || 'Opponent'}${wm.reason ? ` | Cause: ${wm.reason}` : ''}`
        ],
        linkUri: reviewUri,
        linkLabel: 'Open Position in Board ->'
      });
    }
  }

  // 3. Tactics
  doc.addSection('3. Tactics & Mate Conversion');
  doc.addKeyValue('Tactics Found vs. Missed', `${tactics.foundCount || 0} found / ${tactics.missedCount || 0} missed (Spot Rate: ${tactics.spotRatePct != null ? `${tactics.spotRatePct}%` : 'N/A'})`);
  const bm = tactics.byMotif || {};
  doc.addKeyValue(
    'Motif Breakdown',
    `Pins: ${bm.pin?.found || 0}/${(bm.pin?.found || 0) + (bm.pin?.missed || 0)} | Forks: ${bm.fork?.found || 0}/${(bm.fork?.found || 0) + (bm.fork?.missed || 0)} | Skewers: ${bm.skewer?.found || 0}/${(bm.skewer?.found || 0) + (bm.skewer?.missed || 0)} | Discoveries: ${bm.discoveredAttack?.found || 0}/${(bm.discoveredAttack?.found || 0) + (bm.discoveredAttack?.missed || 0)}`
  );
  const mc = tactics.mateConversion || {};
  doc.addKeyValue(
    'Mate-Depth Conversion',
    `M1: ${mc.m1?.found || 0}/${(mc.m1?.found || 0) + (mc.m1?.missed || 0)} | M2: ${mc.m2?.found || 0}/${(mc.m2?.found || 0) + (mc.m2?.missed || 0)} | M3+: ${mc.m3Plus?.found || 0}/${(mc.m3Plus?.found || 0) + (mc.m3Plus?.missed || 0)}`
  );

  // 4. Conversion
  doc.addSection('4. Advantage Conversion & Resilience');
  doc.addKeyValue('Won Positions Converted', `${conv.conversionPct != null ? `${conv.conversionPct}%` : 'N/A'} (${conv.convertedCount || 0}/${conv.wonPositionsCount || 0})`);
  doc.addKeyValue('Throws Per Game', conv.throwsPerGame ?? 0);
  doc.addKeyValue('Resilience', `Lost Positions Saved: ${conv.savedFromLost || 0} | Mistakes Punished: ${conv.mistakesPunished || 0}`);
  const eg = conv.endgameEntry || {};
  doc.addKeyValue('Endgame Entry', `Better: ${eg.better || 0} | Equal: ${eg.equal || 0} | Worse: ${eg.worse || 0}`);
  if (Array.isArray(conv.endgameByType) && conv.endgameByType.length > 0) {
    doc.addParagraph('Endgame Type Breakdown:', { size: 9.5 });
    for (const egRow of conv.endgameByType) {
      const smallTag = egRow.games < 5 ? ' (<5g*)' : '';
      doc.addParagraph(
        `- ${egRow.type}: ${egRow.games}g${smallTag} | Acc: ${egRow.avgAccuracy != null ? `${egRow.avgAccuracy}%` : 'N/A'} | ${egRow.wins}W/${egRow.draws}D/${egRow.losses}L`,
        { indent: 10, size: 8.8 }
      );
    }
  }

  // 5. Clock
  doc.addSection('5. Clock Management');
  if (clock.hasClockData) {
    doc.addKeyValue('Clocked Games', clock.gamesWithClockCount);
    doc.addKeyValue('Avg Opening Time / Move', clock.avgOpeningSecondsPerMove != null ? `${clock.avgOpeningSecondsPerMove}s` : 'N/A');
    doc.addKeyValue('Phase Think Time', `Opening: ${clock.avgSecondsByPhase?.opening ?? 'N/A'}s | Middlegame: ${clock.avgSecondsByPhase?.middlegame ?? 'N/A'}s | Endgame: ${clock.avgSecondsByPhase?.endgame ?? 'N/A'}s`);
    doc.addKeyValue('Time Trouble', `${clock.timeTroubleMovesCount || 0} moves | ${clock.timeTroubleBlundersCount || 0} blunders (${clock.timeTroubleBlunderPct != null ? `${clock.timeTroubleBlunderPct}%` : '0%'})`);
  } else {
    doc.addParagraph('No [%clk ...] clock timestamps recorded in analyzed games yet.');
  }

  // 6. Openings
  doc.addSection('6. Opening Repertoire');
  doc.addKeyValue('Opening Summary', `Acc: ${openings.openingAccuracy != null ? `${openings.openingAccuracy}%` : 'N/A'} | Avg 1st Mistake: ${openings.avgFirstMistakeMove != null ? `Move ${openings.avgFirstMistakeMove}` : 'N/A'} | Avg Book Depth: ${openings.avgBookDepth != null ? `${openings.avgBookDepth}m` : 'N/A'}`);
  if (openings.weapon) {
    const w = openings.weapon;
    const smallFlag = (w.games || 0) < 5 ? ' [Small sample < 5g]' : '';
    doc.addKeyValue('Your Weapon', `${w.side.toUpperCase()} - ${w.eco ? `${w.eco} ` : ''}${w.name} (${w.games}g${smallFlag}, ${w.winRate != null ? `${w.winRate}% Win` : 'N/A'}, ${w.avgAccuracy != null ? `${w.avgAccuracy}% Acc` : 'N/A'})`);
  }

  const renderOpeningTable = (label, list) => {
    if (!Array.isArray(list) || list.length === 0) return;
    doc.y -= 4;
    doc.addParagraph(label, { size: 9.5 });
    const widths = [215, 80, 62, 58, 60];
    doc.addTableRow(['Opening', 'W / D / L', 'Games', 'Acc %', 'Exit Eval'], widths, { bold: true });
    for (const row of list.slice(0, 10)) {
      const exitStr = row.avgExitEval != null ? `${row.avgExitEval >= 0 ? '+' : ''}${(row.avgExitEval / 100).toFixed(2)}` : '-';
      const gamesCell = row.games < 5 ? `${row.games} (<5g*)` : String(row.games);
      doc.addTableRow(
        [
          `${row.eco ? `${row.eco} ` : ''}${row.name}`,
          `${row.wins}/${row.draws}/${row.losses}`,
          gamesCell,
          row.avgAccuracy != null ? `${row.avgAccuracy}%` : '-',
          exitStr
        ],
        widths
      );
    }
  };

  renderOpeningTable('Openings with White:', openings.whiteOpenings);
  renderOpeningTable('Openings with Black:', openings.blackOpenings);
  doc.addParagraph('* Note: Openings or focus areas with fewer than 5 games (<5g) are marked as small sample sizes.', { size: 8.2, color: '0.40 0.42 0.45' });

  // 7. Recommended Woodpecker Drills (with mini-board + clickable deep links)
  if (recommendations?.puzzles?.length > 0) {
    doc.addSection('7. Recommended Woodpecker Drills');
    for (const pz of recommendations.puzzles.slice(0, 5)) {
      const drillUri = baseOrigin ? `${baseOrigin}/woodpecker` : null;
      if (pz.fen) {
        doc.drawMiniBoardRow({
          fen: pz.fen,
          side: pz.fen.includes(' b ') ? 'black' : 'white',
          lines: [
            `${pz.title}${pz.rating ? ` (Rating ${pz.rating})` : ''}`,
            `Themes: ${(pz.themes || []).slice(0, 4).map((t) => `#${t}`).join(' ')}`
          ],
          linkUri: drillUri,
          linkLabel: 'Open Woodpecker Trainer ->'
        });
      } else {
        doc.addParagraph(
          `- ${pz.title}${pz.rating ? ` (${pz.rating})` : ''} - ${(pz.themes || []).slice(0, 3).map((t) => `#${t}`).join(' ')}`,
          { uri: drillUri }
        );
      }
    }
  }

  return doc.buildBytes();
}

export function downloadInsightsPdf({ profile, username = '', appOrigin = '' } = {}) {
  const origin = appOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const bytes = buildInsightsPdfBytes({ profile, username, appOrigin: origin });
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeName = String(username || profile?.usernameKey || 'player')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-|-$/g, '') || 'player';
  const filename = `chess-insights-${safeName}-${new Date().toISOString().slice(0, 10)}.pdf`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
