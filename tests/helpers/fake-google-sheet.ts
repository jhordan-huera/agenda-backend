// Una hoja de Google de mentira para probar el código que el dueño pega en Apps Script (spec 076): lo justo de SpreadsheetApp,
// con lo que importa de su forma de ser (un texto con «=» es una fórmula, el apóstrofo lo evita, las fechas son Date). Y un
// Google que lo publica: responde con una redirección, como el de verdad.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import vm from "node:vm";

const TIMEZONE_OFFSET = "-05:00"; // America/Guayaquil
type Cell = string | number | Date | { formula: string };

/** Una lista de celda o una regla de color: lo que se le puso, por el nombre de cada función. */
type FakeRule = Record<string, any>;
/** Una regla de color puesta a mano en otra columna. */
export const ownRule = (column: number, columns = 1): FakeRule => ({ own: true, getRanges: () => [{ getColumn: () => column, getNumColumns: () => columns }] });

export class FakeSheet {
  cells: Cell[][] = [];
  rules: FakeRule[] = [];
  /** La lista de la celda, por columna. */
  lists = new Map<number, string[]>();
  formats = new Map<number, string>();
  name: string;
  private book: FakeBook;
  constructor(name: string, book: FakeBook) {
    this.name = name;
    this.book = book;
  }
  getName = () => this.name;
  getParent = () => this.book;
  getMaxRows = () => 1000;
  getLastRow = () => this.cells.findLastIndex((row) => row?.some((cell) => cell !== "" && cell !== undefined)) + 1;
  getLastColumn = () => Math.max(0, ...this.cells.map((row) => (row ?? []).findLastIndex((cell) => cell !== "" && cell !== undefined) + 1));
  setFrozenRows = () => this;
  setColumnWidth = () => this;
  getConditionalFormatRules = () => [...this.rules];
  setConditionalFormatRules = (rules: FakeRule[]) => void (this.rules = rules);
  getRange = (row: number, column: number, rows = 1, columns = 1) => {
    if (!(row > 0 && column > 0 && rows > 0 && columns > 0)) throw new Error("Las coordenadas del intervalo están fuera de las dimensiones de la hoja.");
    const sheet = this;
    const store = (value: unknown): Cell => {
      if (typeof value === "string" && value.startsWith("=")) return { formula: value };
      if (typeof value === "string" && value.startsWith("'")) return value.slice(1);
      return value as Cell;
    };
    const range = {
      getSheet: () => sheet,
      getRow: () => row,
      getColumn: () => column,
      getNumRows: () => rows,
      getNumColumns: () => columns,
      getValues: () =>
        Array.from({ length: rows }, (_, r) =>
          Array.from({ length: columns }, (_, c) => {
            const cell = sheet.cells[row - 1 + r]?.[column - 1 + c] ?? "";
            return typeof cell === "object" && "formula" in cell ? "#FÓRMULA" : cell;
          }),
        ),
      getValue: () => range.getValues()[0][0],
      setValues: (values: unknown[][]) => {
        if (values.length !== rows || values.some((line) => line.length !== columns)) throw new Error("El número de filas o columnas no coincide.");
        values.forEach((line, r) => line.forEach((value, c) => ((sheet.cells[row - 1 + r] ??= [])[column - 1 + c] = store(value))));
        return range;
      },
      setValue: (value: unknown) => range.setValues([[value]]),
      setNumberFormat: (format: string) => {
        for (let c = 0; c < columns; c++) sheet.formats.set(column + c, format);
        return range;
      },
      setDataValidation: (rule: FakeRule) => {
        for (let c = 0; c < columns; c++) sheet.lists.set(column + c, rule.requireValueInList);
        return range;
      },
    } as Record<string, any>;
    for (const name of ["setFontWeight", "setFontColor", "setBackground", "setVerticalAlignment", "setWrap"]) range[name] = () => range;
    return range;
  };
}

export class FakeBook {
  sheets: FakeSheet[] = [new FakeSheet("Hoja 1", this)];
  getSheets = () => [...this.sheets];
  getSheetByName = (name: string) => this.sheets.find((sheet) => sheet.name === name) ?? null;
  getUrl = () => "https://docs.google.com/spreadsheets/d/hoja-falsa/edit";
  getSpreadsheetTimeZone = () => "America/Guayaquil";
  insertSheet = (name: string, index = this.sheets.length) => {
    if (this.getSheetByName(name)) throw new Error(`Ya existe una hoja llamada ${name}.`);
    const sheet = new FakeSheet(name, this);
    this.sheets.splice(index, 0, sheet);
    return sheet;
  };
  deleteSheet = (sheet: FakeSheet) => void (this.sheets = this.sheets.filter((other) => other !== sheet));
  /** Las filas de una pestaña como textos, sin la de los títulos. */
  rows = (name: string) => (this.getSheetByName(name)?.cells.slice(1) ?? []).map((row) => [...row].map((cell) => (cell instanceof Date ? cell.toISOString() : (cell ?? ""))));
}

const pad = (value: number) => String(value).padStart(2, "0");

/** El código pegado en una hoja: `post` es lo que hace la aplicación web y `edit`, cambiar una celda a mano. */
export function installScript(code: string, book: FakeBook) {
  const rule = () => {
    const made: FakeRule = { getRanges: () => made.setRanges };
    const builder: Record<string, any> = { build: () => made };
    for (const name of ["requireValueInList", "setAllowInvalid", "whenTextEqualTo", "setBackground", "setRanges"]) {
      builder[name] = (value: unknown) => {
        made[name] = value;
        return builder;
      };
    }
    return builder;
  };
  const context = vm.createContext({
    console: { error: () => undefined },
    Date,
    SpreadsheetApp: { getActiveSpreadsheet: () => book, flush: () => undefined, newDataValidation: rule, newConditionalFormatRule: rule },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => undefined }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (text: string) => ({ text, setMimeType: () => ({ text }) }) },
    Utilities: {
      parseDate: (day: string) => new Date(`${day}T00:00:00${TIMEZONE_OFFSET}`),
      formatDate: (date: Date, _zone: string, format: string) => {
        const local = new Date(date.getTime() - 5 * 3600_000);
        return format.replace("yyyy", String(local.getUTCFullYear())).replace("MM", pad(local.getUTCMonth() + 1)).replace("dd", pad(local.getUTCDate()));
      },
    },
  });
  vm.runInContext(code, context);
  return {
    post: (contents: string): string => (context.doPost as (event: unknown) => { text: string })({ postData: { contents } }).text,
    edit: (sheet: FakeSheet, row: number, column: number, value: string) => {
      const range = sheet.getRange(row, column);
      const oldValue = range.getValue() || undefined;
      range.setValue(value);
      (context.onEdit as (event: unknown) => void)({ range, value: value || undefined, oldValue });
    },
  };
}

export const SCRIPT_PATH = `/macros/s/${"A".repeat(40)}/exec`;

/** Un Google que publica una hoja. `mode`: «bien», «entrar» (no quedó para cualquiera), «html», «404» o «lento». */
export async function fakeGoogle() {
  let script: ReturnType<typeof installScript> | null = null;
  const answers: string[] = [];
  const state = { mode: "bien", posts: 0 };
  const server = createServer(async (req, res) => {
    if (req.method === "GET") {
      const answer = answers[Number(req.url?.split("/").at(-1))];
      return void res.writeHead(answer === undefined ? 404 : 200, { "Content-Type": "application/json" }).end(answer);
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    state.posts++;
    if (state.mode === "404" || req.url !== SCRIPT_PATH) return void res.writeHead(404).end("<html>No encontrado</html>");
    if (state.mode === "entrar") return void res.writeHead(302, { Location: "https://accounts.google.com/ServiceLogin" }).end();
    if (state.mode === "html") return void res.writeHead(200).end("<html>Authorization needed</html>");
    answers.push(script!.post(body));
    res.writeHead(302, { Location: `/respuesta/${answers.length - 1}` }).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    state,
    publish: (code: string, book: FakeBook) => (script = installScript(code, book)),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
