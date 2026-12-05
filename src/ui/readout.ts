/** Panel de lectura: todo lo que el sistema capta, agrupado como en un instrumento. */

export interface ReadoutRow {
  label: string;
  value: string;
  /** active = azul (algo ocurre ahora); muted = gris (sin señal). */
  tone?: "active" | "muted";
}

export interface ReadoutCell {
  value: string;
  tone?: ReadoutRow["tone"];
}

/** Tabla con una columna por fuente (p. ej. una por mano). */
export interface ReadoutTable {
  columns: ReadoutCell[];
  rows: { label: string; cells: ReadoutCell[] }[];
}

export interface ReadoutNote {
  note: string;
  freq: number;
  sounding: boolean;
}

export interface ReadoutGroup {
  title: string;
  /** Dato breve alineado a la derecha del título. */
  aside?: string;
  asideTone?: ReadoutRow["tone"];
  rows: ReadoutRow[];
  table?: ReadoutTable;
  notes?: ReadoutNote[];
}

/**
 * MediaPipe etiqueta la lateralidad suponiendo una imagen espejada (selfie).
 * Le pasamos los cuadros sin espejar, así que la etiqueta llega invertida.
 */
export function handSide(label: string): string {
  if (label === "Left") return "Derecha";
  if (label === "Right") return "Izquierda";
  return "Mano";
}

const MODES: Record<string, string> = {
  none: "libre",
  draw: "dibuja",
  hold: "sostiene",
  ui: "controles",
  "-": "libre",
};

export function modeLabel(mode: string): string {
  return MODES[mode] ?? mode;
}

export function fmtHz(f: number): string {
  return f >= 100 ? f.toFixed(0) : f.toFixed(1);
}

export function fmtPoint(x: number, y: number): string {
  return `${Math.round(x)}, ${Math.round(y)}`;
}

function el(tag: string, cls: string, text?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const toned = (cls: string, tone?: ReadoutRow["tone"]) => (tone ? `${cls} is-${tone}` : cls);

export function renderReadout(root: HTMLElement, groups: ReadoutGroup[]): void {
  const out: HTMLElement[] = [];
  for (const g of groups) {
    const section = el("section", "ro-group");
    const head = el("div", "ro-head");
    head.append(el("h2", "ro-title", g.title));
    if (g.aside) head.append(el("span", toned("ro-aside", g.asideTone), g.aside));
    section.append(head);

    if (g.rows.length) {
      const dl = el("dl", "ro-rows");
      for (const r of g.rows) {
        dl.append(el("dt", "ro-label", r.label), el("dd", toned("ro-value", r.tone), r.value));
      }
      section.append(dl);
    }

    if (g.table?.columns.length) {
      const table = el("table", "ro-table");
      const headRow = el("tr", "");
      headRow.append(el("td", ""));
      for (const c of g.table.columns) {
        const th = el("th", toned("ro-col", c.tone), c.value);
        th.setAttribute("scope", "col");
        headRow.append(th);
      }
      const thead = el("thead", "");
      thead.append(headRow);
      const tbody = el("tbody", "");
      for (const r of g.table.rows) {
        const tr = el("tr", "");
        const th = el("th", "ro-label", r.label);
        th.setAttribute("scope", "row");
        tr.append(th, ...r.cells.map((c) => el("td", toned("ro-value", c.tone), c.value)));
        tbody.append(tr);
      }
      table.append(thead, tbody);
      section.append(table);
    }

    if (g.notes?.length) {
      const list = el("ol", "ro-notes");
      for (const n of g.notes) {
        const li = el("li", `ro-note${n.sounding ? " is-active" : ""}`);
        li.append(el("span", "ro-note-name", n.note), el("span", "ro-note-hz", fmtHz(n.freq)));
        list.append(li);
      }
      section.append(list);
    }
    out.push(section);
  }
  root.replaceChildren(...out);
}
