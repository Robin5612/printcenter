/** Cloudflare Worker entry point for the vinext-starter template. */
import {
  handleImageOptimization,
  DEFAULT_DEVICE_SIZES,
  DEFAULT_IMAGE_SIZES,
} from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { createDocumentPdfDataUri } from "../app/document-pdf";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  FILES: R2Bucket;
  EMAIL_ENCRYPTION_KEY?: string;
  PRINTCENTER_OWNER_EMAIL?: string;
  PUBLIC_APP_ORIGIN?: string;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: {
          format: string;
          quality: number;
        }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

type DirectoryCustomerRow = {
  id: number;
  customer_number: string;
  name: string;
  contact_salutation: string | null;
  contact_first_name: string | null;
  contact_last_name: string | null;
  email: string | null;
  phone: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  country: string;
  markup_percent: number;
  status: string;
};
type DirectoryEmployeeRow = {
  id: number;
  customer_id: number;
  name: string;
  salutation: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  phone: string | null;
  login: string;
  mail_to_main: number;
};
type DirectorySupplierRow = {
  id: number;
  supplier_number: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  group_name: string | null;
};
type StateEmployee = {
  id: number;
  name: string;
  salutation?: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone: string;
  login: string;
  password?: string;
  mailToMain: boolean;
};
type StateCustomer = {
  id: number;
  number: string;
  name: string;
  contactSalutation?: string;
  contactFirstName?: string;
  contactLastName?: string;
  email: string;
  phone: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  markup: number;
  status: string;
  turnover: number;
  employees: StateEmployee[];
};
type StateSupplier = {
  id: number;
  number: string;
  name: string;
  group: string;
  contact: string;
  email: string;
  phone: string;
};
type StateArticle = {
  id: number;
  sku: string;
  designation1: string;
  designation2: string;
  name: string;
  customerId?: number;
  supplier: string;
  stock: number;
  minimum: number;
  unitPrice: number;
  stockHistory: Array<{
    date: string;
    change: number;
    stock: number;
    reason: string;
  }>;
  templates: Array<{ id: number; file: string; addedAt: string; url?: string }>;
};
type StateDocumentItem = {
  articleId: number;
  sku: string;
  article: string;
  quantity: number;
  requestedQuantities?: number[];
  unitPrice: number;
  subtotal: number;
  markupAmount: number;
  total: number;
  printFile?: string;
  printFileUrl?: string;
  supplierGzd?: string;
  supplierGzdUrl?: string;
  gzdStatus?: "Freigegeben" | "In Prüfung" | "Abgelehnt";
  offerOptions?: Array<{
    quantity: number;
    unitPrice: number;
    supplierTotal?: number;
  }>;
};
type StateDocument = {
  id: number;
  number: string;
  type: string;
  customerId: number;
  customer: string;
  employeeId?: number;
  employee: string;
  supplier?: string;
  supplierId?: number;
  supplierToken?: string;
  projectId?: number;
  articleId?: number;
  article: string;
  quantity: number;
  requestedQuantities?: number[];
  unitPrice: number;
  subtotal: number;
  markupPercent: number;
  markupAmount: number;
  total: number;
  date: string;
  createdAt?: string;
  deliveryDate?: string;
  supplierLeadTime?: string;
  supplierDeliveryDate?: string;
  supplierDeliveryNote?: string;
  supplierReference?: string;
  bindingDeliveryConfirmationDue?: string;
  note?: string;
  requestText?: string;
  documentText?: string;
  attachDocument?: boolean;
  attachGzd?: boolean;
  printFile?: string;
  printFileUrl?: string;
  supplierGzd?: string;
  supplierGzdUrl?: string;
  supplierNote?: string;
  gzdStatus?: "Freigegeben" | "In Prüfung" | "Abgelehnt";
  offerOptions?: Array<{
    quantity: number;
    unitPrice: number;
    supplierTotal?: number;
  }>;
  items?: StateDocumentItem[];
  status: string;
};
type StateBackendUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  password: string;
  active: boolean;
};
type StateWorkflow = {
  requestTemplate: string;
  offerTemplate: string;
  orderTemplate: string;
  confirmationTemplate: string;
  reorderPointSubject: string;
  reorderPointTemplate: string;
  requestRecipient: "customer" | "supplier" | "system";
  offerRecipient: "customer" | "supplier" | "system";
  orderRecipient: "customer" | "supplier" | "system";
  confirmationRecipient: "customer" | "supplier" | "system";
  reorderPointRecipient: "customer" | "supplier" | "system";
  employeeLoginSubject: string;
  employeeLoginTemplate: string;
  customerPasswordResetSubject: string;
  customerPasswordResetTemplate: string;
  backendPasswordResetSubject: string;
  backendPasswordResetTemplate: string;
  supplierOfferSubject: string;
  offerEmail: string;
  orderEmail: string;
  attachRequestDocument: boolean;
  attachRequestGzd: boolean;
  attachOfferDocument: boolean;
  attachOfferGzd: boolean;
  attachOrderDocument: boolean;
  attachOrderGzd: boolean;
  attachConfirmationDocument: boolean;
  attachConfirmationGzd: boolean;
};
type FullState = {
  revision?: string;
  customers: StateCustomer[];
  suppliers: StateSupplier[];
  groups: string[];
  articles: StateArticle[];
  documents: StateDocument[];
  backendUsers: StateBackendUser[];
  workflowSettings: StateWorkflow;
};

const json = (data: unknown, init?: ResponseInit) =>
  Response.json(data, { headers: { "Cache-Control": "no-store" }, ...init });

function publicAppOrigin(env: Env, url: URL) {
  try {
    const configured = new URL(env.PUBLIC_APP_ORIGIN || url.origin);
    if (configured.protocol === "https:") return configured.origin;
  } catch {
    // Eine ungültige Konfiguration fällt sicher auf den Worker-Ursprung zurück.
  }
  return url.origin;
}

function requestOrigins(request: Request, url: URL, env: Env) {
  const origins = new Set([url.origin]);
  origins.add(publicAppOrigin(env, url));
  return origins;
}

const sameOriginRequest = (request: Request, url: URL, env: Env) => {
  const origin = request.headers.get("Origin");
  return origin === url.origin;
};

async function tableExists(db: D1Database, name: string) {
  return Boolean(
    await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
      )
      .bind(name)
      .first(),
  );
}

async function readDirectory(db: D1Database) {
  const [customerRows, employeeRows, supplierRows, groupRows] =
    await Promise.all([
      db
        .prepare(
          "SELECT id, customer_number, name, contact_salutation, contact_first_name, contact_last_name, email, phone, street, postal_code, city, country, markup_percent, status FROM customers ORDER BY name",
        )
        .all<DirectoryCustomerRow>(),
      db
        .prepare(
          "SELECT id, customer_id, name, salutation, first_name, last_name, email, phone, login, mail_to_main FROM customer_employees WHERE active = 1 ORDER BY name",
        )
        .all<DirectoryEmployeeRow>(),
      db
        .prepare(
          "SELECT s.id, s.supplier_number, s.name, s.contact_name, s.email, s.phone, g.name AS group_name FROM suppliers s LEFT JOIN supplier_groups g ON g.id = s.group_id ORDER BY s.name",
        )
        .all<DirectorySupplierRow>(),
      db
        .prepare("SELECT name FROM supplier_groups ORDER BY name")
        .all<{ name: string }>(),
    ]);
  const employeesByCustomer = new Map<number, DirectoryEmployeeRow[]>();
  for (const employee of employeeRows.results)
    employeesByCustomer.set(employee.customer_id, [
      ...(employeesByCustomer.get(employee.customer_id) ?? []),
      employee,
    ]);
  return {
    customers: customerRows.results.map((customer) => ({
      id: customer.id,
      number: customer.customer_number,
      name: customer.name,
      contactSalutation: customer.contact_salutation ?? "Divers",
      contactFirstName: customer.contact_first_name ?? "",
      contactLastName: customer.contact_last_name ?? "",
      email: customer.email ?? "",
      phone: customer.phone ?? "",
      street: customer.street ?? "",
      postalCode: customer.postal_code ?? "",
      city: customer.city ?? "",
      country: customer.country,
      markup: customer.markup_percent,
      status: customer.status === "active" ? "Aktiv" : "Entwurf",
      turnover: 0,
      employees: (employeesByCustomer.get(customer.id) ?? []).map(
        (employee) => ({
          id: employee.id,
          name: employee.name,
          salutation: employee.salutation ?? "Divers",
          firstName: employee.first_name ?? employee.name.split(" ")[0] ?? "",
          lastName:
            employee.last_name ?? employee.name.split(" ").slice(1).join(" "),
          email: employee.email,
          phone: employee.phone ?? "",
          login: employee.login,
          mailToMain: Boolean(employee.mail_to_main),
        }),
      ),
    })),
    suppliers: supplierRows.results.map((supplier) => ({
      id: supplier.id,
      number: supplier.supplier_number,
      name: supplier.name,
      group: supplier.group_name ?? "Ohne Gruppe",
      contact: supplier.contact_name ?? "",
      email: supplier.email ?? "",
      phone: supplier.phone ?? "",
    })),
    groups: groupRows.results.map((group) => group.name),
  };
}

async function nextNumber(db: D1Database, table: "customers" | "suppliers") {
  const column = table === "customers" ? "customer_number" : "supplier_number";
  const prefix = table === "customers" ? "K-" : "L-";
  const floor = table === "customers" ? 10038 : 2053;
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(${column}, 3) AS INTEGER)) AS value FROM ${table}`,
    )
    .first<{ value: number | null }>();
  return `${prefix}${Math.max(floor - 1, row?.value ?? 0) + 1}`;
}

async function resolveGroupId(db: D1Database, name: string) {
  if (!name || name === "Ohne Gruppe") return null;
  await db
    .prepare("INSERT OR IGNORE INTO supplier_groups (name) VALUES (?)")
    .bind(name)
    .run();
  return (
    (
      await db
        .prepare("SELECT id FROM supplier_groups WHERE name = ?")
        .bind(name)
        .first<{ id: number }>()
    )?.id ?? null
  );
}

const parseJson = <T>(value: string | null | undefined, fallback: T): T => {
  try {
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
};

type EmailSecurity = "tls" | "starttls" | "none";
type EmailSenderRow = {
  id: number;
  label: string;
  provider: string;
  from_name: string;
  from_email: string;
  reply_to: string;
  smtp_host: string;
  smtp_port: number;
  security: EmailSecurity;
  username: string;
  password_ciphertext: string | null;
  active: number;
  is_default: number;
  last_tested_at: string | null;
  last_test_status: string | null;
  created_at: string;
  updated_at: string;
};
type EmailAttachment = {
  filename: string;
  contentType: string;
  contentBase64: string;
};

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const base64ToBytes = (value: string) => {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};
const utf8Base64 = (value: string) =>
  bytesToBase64(new TextEncoder().encode(value));
const wrapBase64 = (value: string) =>
  value.match(/.{1,76}/g)?.join("\r\n") ?? "";
const safeMailHeader = (value: string) => value.replace(/[\r\n]+/g, " ").trim();
const safeAttachmentName = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "datei";
const safeContentType = (value: string) =>
  /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(value)
    ? value
    : "application/octet-stream";

async function emailEncryptionSecret(env: Env, db: D1Database) {
  if (env.EMAIL_ENCRYPTION_KEY?.trim()) return env.EMAIL_ENCRYPTION_KEY.trim();
  throw new Error("EMAIL_ENCRYPTION_KEY fehlt.");
}

async function emailEncryptionKey(env: Env, db: D1Database) {
  const material = new TextEncoder().encode(
    await emailEncryptionSecret(env, db),
  );
  const digest = await crypto.subtle.digest("SHA-256", material);
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

async function encryptEmailPassword(
  env: Env,
  db: D1Database,
  password: string,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await emailEncryptionKey(env, db),
    new TextEncoder().encode(password),
  );
  return `v1.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(encrypted))}`;
}

async function decryptEmailPassword(
  env: Env,
  db: D1Database,
  ciphertext: string,
) {
  const [version, iv, encrypted] = ciphertext.split(".");
  if (version !== "v1" || !iv || !encrypted)
    throw new Error("Das gespeicherte SMTP-Passwort ist ungültig.");
  const cleartext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(iv) },
    await emailEncryptionKey(env, db),
    base64ToBytes(encrypted),
  );
  return new TextDecoder().decode(cleartext);
}

const publicEmailSender = (row: EmailSenderRow) => ({
  id: Number(row.id),
  label: row.label,
  provider: row.provider,
  fromName: row.from_name,
  fromEmail: row.from_email,
  replyTo: row.reply_to,
  smtpHost: row.smtp_host,
  smtpPort: Number(row.smtp_port),
  security: row.security,
  username: row.username,
  passwordConfigured: Boolean(row.password_ciphertext),
  active: Boolean(row.active),
  isDefault: Boolean(row.is_default),
  lastTestedAt: row.last_tested_at,
  lastTestStatus: row.last_test_status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

async function readEmailSenders(db: D1Database) {
  const rows = await db
    .prepare(
      "SELECT * FROM email_sender_profiles ORDER BY is_default DESC, active DESC, label COLLATE NOCASE",
    )
    .all<EmailSenderRow>();
  return rows.results.map(publicEmailSender);
}

const validEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !/[\r\n]/.test(value);
const renderEmailTemplate = (
  template: string,
  values: Record<string, string | number>,
) =>
  Object.entries(values).reduce(
    (result, [key, value]) => result.replaceAll(`{${key}}`, String(value)),
    template,
  );
const validSmtpHost = (value: string) =>
  /^(?=.{1,253}$)(?!-)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)*[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(
    value,
  ) &&
  value !== "localhost" &&
  !value.endsWith(".local");

function validateEmailSenderBody(body: Record<string, unknown>) {
  const label = String(body.label || "").trim();
  const fromName = String(body.fromName || "").trim();
  const fromEmail = String(body.fromEmail || "").trim();
  const replyTo = String(body.replyTo || "").trim();
  const smtpHost = String(body.smtpHost || "")
    .trim()
    .toLowerCase();
  const smtpPort = Number(body.smtpPort);
  const username = String(body.username || "").trim();
  const security = String(body.security || "starttls") as EmailSecurity;
  if (!label || !fromName || !username)
    throw new Error(
      "Profilname, Absendername und Benutzername sind Pflichtfelder.",
    );
  if (!validEmail(fromEmail) || (replyTo && !validEmail(replyTo)))
    throw new Error("Bitte gültige Absender- und Antwortadressen eingeben.");
  if (!validSmtpHost(smtpHost))
    throw new Error("Bitte einen gültigen öffentlichen SMTP-Host eingeben.");
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535)
    throw new Error("Der SMTP-Port ist ungültig.");
  if (smtpPort === 25)
    throw new Error(
      "SMTP-Port 25 ist nicht verfügbar. Bitte 465, 587 oder 2525 verwenden.",
    );
  if (!["tls", "starttls"].includes(security))
    throw new Error("Die gewählte SMTP-Verschlüsselung ist ungültig.");
  return {
    label,
    provider: String(body.provider || "custom"),
    fromName,
    fromEmail,
    replyTo,
    smtpHost,
    smtpPort,
    security,
    username,
    active: body.active !== false,
    isDefault: Boolean(body.isDefault) && body.active !== false,
  };
}

async function sendSmtpMessage(
  profile: EmailSenderRow,
  password: string,
  recipient: string,
  subject: string,
  body: string,
  attachments: EmailAttachment[] = [],
) {
  if (!["tls", "starttls"].includes(profile.security))
    throw new Error("TLS erforderlich");
  if (!validEmail(recipient))
    throw new Error("Bitte eine gültige Empfängeradresse eingeben.");
  const attachmentBytes = attachments.reduce(
    (total, attachment) =>
      total + Math.ceil((attachment.contentBase64.length * 3) / 4),
    0,
  );
  if (
    attachments.some(
      (attachment) => attachment.contentBase64.length > 11_200_000,
    )
  )
    throw new Error("Ein E-Mail-Anhang ist grösser als 8 MB.");
  if (attachmentBytes > 12_000_000)
    throw new Error("Die E-Mail-Anhänge sind zusammen grösser als 12 MB.");
  const { connect } = await import("cloudflare:sockets");
  let socket = connect(
    { hostname: profile.smtp_host, port: Number(profile.smtp_port) },
    {
      secureTransport:
        profile.security === "tls"
          ? "on"
          : profile.security === "starttls"
            ? "starttls"
            : "off",
      allowHalfOpen: false,
    },
  );
  await socket.opened;
  let reader = socket.readable.getReader();
  let writer = socket.writable.getWriter();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let pending = "";
  const readResponse = async () => {
    const lines: string[] = [];
    while (true) {
      const lineEnd = pending.indexOf("\r\n");
      if (lineEnd >= 0) {
        const line = pending.slice(0, lineEnd);
        pending = pending.slice(lineEnd + 2);
        lines.push(line);
        if (/^\d{3} /.test(line)) return lines.join("\n");
        continue;
      }
      const result = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("Zeitüberschreitung beim SMTP-Server.")),
            15000,
          ),
        ),
      ]);
      if (result.done)
        throw new Error("Der SMTP-Server hat die Verbindung beendet.");
      pending += decoder.decode(result.value, { stream: true });
    }
  };
  const expect = async (codes: number[]) => {
    const response = await readResponse();
    const code = Number(response.slice(0, 3));
    if (!codes.includes(code))
      throw new Error(
        `SMTP ${code || "Fehler"}: ${response.replace(/\n/g, " · ").slice(0, 240)}`,
      );
    return response;
  };
  const writeLine = (value: string) =>
    writer.write(encoder.encode(`${value}\r\n`));
  try {
    await expect([220]);
    await writeLine("EHLO printcenter.local");
    await expect([250]);
    if (profile.security === "starttls") {
      await writeLine("STARTTLS");
      await expect([220]);
      reader.releaseLock();
      writer.releaseLock();
      socket = socket.startTls();
      await socket.opened;
      reader = socket.readable.getReader();
      writer = socket.writable.getWriter();
      pending = "";
      await writeLine("EHLO printcenter.local");
      await expect([250]);
    }
    await writeLine("AUTH LOGIN");
    await expect([334]);
    await writeLine(utf8Base64(profile.username));
    await expect([334]);
    await writeLine(utf8Base64(password));
    await expect([235]);
    await writeLine(`MAIL FROM:<${profile.from_email}>`);
    await expect([250]);
    await writeLine(`RCPT TO:<${recipient}>`);
    await expect([250, 251]);
    await writeLine("DATA");
    await expect([354]);
    const commonHeaders = [
      `From: =?UTF-8?B?${utf8Base64(safeMailHeader(profile.from_name))}?= <${profile.from_email}>`,
      `To: ${recipient}`,
      `Reply-To: ${profile.reply_to || profile.from_email}`,
      `Subject: =?UTF-8?B?${utf8Base64(safeMailHeader(subject))}?=`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@printcenter.local>`,
      "MIME-Version: 1.0",
    ];
    let message: string;
    if (!attachments.length) {
      message = [
        ...commonHeaders,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        wrapBase64(utf8Base64(body)),
      ].join("\r\n");
    } else {
      const boundary = `----=_Printcenter_${crypto.randomUUID()}`;
      const parts = [
        `--${boundary}`,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        wrapBase64(utf8Base64(body)),
      ];
      for (const attachment of attachments) {
        const filename = safeAttachmentName(attachment.filename);
        parts.push(
          `--${boundary}`,
          `Content-Type: ${safeContentType(attachment.contentType)}; name="${filename}"`,
          "Content-Transfer-Encoding: base64",
          `Content-Disposition: attachment; filename="${filename}"`,
          "",
          wrapBase64(attachment.contentBase64.replace(/\s+/g, "")),
        );
      }
      parts.push(`--${boundary}--`);
      message = [
        ...commonHeaders,
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
        "",
        ...parts,
      ].join("\r\n");
    }
    await writer.write(
      encoder.encode(`${message.replace(/^\./gm, "..")}\r\n.\r\n`),
    );
    await expect([250]);
    await writeLine("QUIT");
    await expect([221]);
  } finally {
    reader.releaseLock();
    writer.releaseLock();
    await socket.close().catch(() => undefined);
  }
}

async function sendSmtpTest(
  profile: EmailSenderRow,
  password: string,
  recipient: string,
) {
  return sendSmtpMessage(
    profile,
    password,
    recipient,
    "Printcenter – SMTP-Test erfolgreich",
    [
      "Diese Testmail wurde über das Printcenter versendet.",
      "",
      `Absenderprofil: ${profile.label}`,
      `SMTP-Server: ${profile.smtp_host}:${profile.smtp_port}`,
      "",
      "Die Verbindung und Anmeldung funktionieren.",
    ].join("\r\n"),
  );
}

async function sendRequestEmails(
  body: Record<string, unknown>,
  request: Request,
  url: URL,
  env: Env,
  db: D1Database,
) {
  if (!sameOriginRequest(request, url, env))
    return json({ error: "Diese Anfrage ist nicht erlaubt." }, { status: 403 });

  const customerId = Number(body.customerId);
  const employeeId = Number(body.employeeId);
  const articleId = Number(body.articleId);
  const projectId = Number(body.projectId);
  const requestNumber = safeMailHeader(String(body.number || ""));
  const supplierToken = safeMailHeader(String(body.supplierToken || ""));
  const deliveryDate = String(body.deliveryDate || "").trim();
  const note = String(body.note || "")
    .trim()
    .slice(0, 5000);
  const quantities = (Array.isArray(body.quantities) ? body.quantities : [])
    .map(Number)
    .filter((quantity) => Number.isInteger(quantity) && quantity > 0)
    .slice(0, 5);
  if (
    !Number.isInteger(customerId) ||
    !Number.isInteger(employeeId) ||
    !Number.isInteger(articleId) ||
    !Number.isInteger(projectId) ||
    projectId <= 0 ||
    !/^AF-\d{4}-\d{3,}$/.test(requestNumber) ||
    !validKey(supplierToken) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ||
    !quantities.length
  )
    return json(
      { error: "Die Anfragedaten für den Mailversand sind unvollständig." },
      { status: 400 },
    );

  const requestRow = await db
    .prepare(
      "SELECT a.id AS article_id, a.sku, a.designation_1, a.designation_2, a.supplier_id, a.supplier_group_id, c.id AS customer_id, c.name AS customer_name, c.email AS customer_email, c.markup_percent, e.id AS employee_id, e.name AS employee_name, e.email AS employee_email, e.mail_to_main, s.name AS supplier_name, g.name AS group_name FROM articles a JOIN customers c ON c.id = a.customer_id JOIN customer_employees e ON e.id = ? AND e.customer_id = c.id AND e.active = 1 LEFT JOIN suppliers s ON s.id = a.supplier_id LEFT JOIN supplier_groups g ON g.id = a.supplier_group_id WHERE a.id = ? AND c.id = ?",
    )
    .bind(employeeId, articleId, customerId)
    .first<Record<string, string | number | null>>();
  if (!requestRow)
    return json(
      {
        error:
          "Kunde, Mitarbeiter oder Artikel konnte nicht verifiziert werden.",
      },
      { status: 404 },
    );

  let recipientRows: Array<Record<string, string | number | null>> = [];
  let targetLabel = "Lieferant";
  if (requestRow.supplier_id != null) {
    const supplier = await db
      .prepare("SELECT id, name, email FROM suppliers WHERE id = ?")
      .bind(Number(requestRow.supplier_id))
      .first<Record<string, string | number | null>>();
    if (supplier) {
      recipientRows = [supplier];
      targetLabel = String(supplier.name);
    }
  } else if (requestRow.supplier_group_id != null) {
    const suppliers = await db
      .prepare(
        "SELECT id, name, email FROM suppliers WHERE group_id = ? ORDER BY name COLLATE NOCASE",
      )
      .bind(Number(requestRow.supplier_group_id))
      .all<Record<string, string | number | null>>();
    recipientRows = suppliers.results;
    targetLabel = `Lieferantengruppe · ${String(requestRow.group_name || "")}`;
  }
  const supplierRecipients = Array.from(
    new Set(
      recipientRows
        .map((row) =>
          String(row.email || "")
            .trim()
            .toLowerCase(),
        )
        .filter(validEmail),
    ),
  );

  const sender = await db
    .prepare(
      "SELECT * FROM email_sender_profiles WHERE active = 1 ORDER BY is_default DESC, id LIMIT 1",
    )
    .first<EmailSenderRow>();
  if (!sender?.password_ciphertext)
    return json(
      {
        error:
          "Bitte zuerst unter E-Mail-Einstellungen einen aktiven SMTP-Absender einrichten.",
      },
      { status: 400 },
    );
  const workflow = await db
    .prepare(
      "SELECT request_template, request_recipient, supplier_offer_subject, attach_request_document, attach_request_gzd FROM workflow_settings ORDER BY id LIMIT 1",
    )
    .first<Record<string, string | number | null>>();
  if (!workflow)
    return json(
      { error: "Die Anfragevorlage wurde nicht gefunden." },
      { status: 500 },
    );
  const customerRecipients = Array.from(
    new Set(
      [
        String(requestRow.employee_email || "")
          .trim()
          .toLowerCase(),
        Number(requestRow.mail_to_main)
          ? String(requestRow.customer_email || "")
              .trim()
              .toLowerCase()
          : "",
      ].filter(validEmail),
    ),
  );
  const recipientKind = String(workflow.request_recipient || "supplier");
  const recipients =
    recipientKind === "customer"
      ? customerRecipients
      : recipientKind === "system"
        ? [String(sender.from_email).trim().toLowerCase()].filter(validEmail)
        : supplierRecipients;
  if (!recipients.length)
    return json(
      {
        error:
          "Für den gewählten Workflow-Empfänger ist keine gültige E-Mail-Adresse hinterlegt.",
      },
      { status: 400 },
    );

  const article = [
    String(requestRow.designation_1 || ""),
    String(requestRow.designation_2 || ""),
  ]
    .filter(Boolean)
    .join(" · ");
  const quantitiesText = quantities
    .map((quantity) => `${quantity} Stück`)
    .join(", ");
  const supplierLink = `${publicAppOrigin(env, url)}/supplier-offer/${encodeURIComponent(supplierToken)}`;
  const values = {
    supplier: targetLabel,
    customer: String(requestRow.customer_name),
    article,
    quantity: quantitiesText,
    quantities: quantitiesText,
    deliveryDate,
    note: note || "Keine Bemerkung",
    project: projectId,
    requestNumber,
    supplierLink,
  };
  const requestText = renderEmailTemplate(
    String(workflow.request_template || "").replaceAll("\\n", "\n"),
    values,
  );
  const actionText = [
    "Anfrage online beantworten:",
    supplierLink,
    `Anfragenummer: ${requestNumber}`,
  ].join("\n");
  const messageBody = requestText.includes(supplierLink)
    ? `${requestText}\n\nAnfragenummer: ${requestNumber}`
    : `${requestText}\n\n${actionText}`;
  const subject = renderEmailTemplate(
    String(workflow.supplier_offer_subject || "Neue Anfrage {project}"),
    values,
  );

  const attachments: EmailAttachment[] = [];
  const warnings: string[] = [];
  if (Number(workflow.attach_request_document)) {
    const pdfDataUri = await createDocumentPdfDataUri({
      number: requestNumber,
      type: "Anfrage",
      status: "Versendet",
      date: new Intl.DateTimeFormat("de-CH").format(new Date()),
      customer: String(requestRow.customer_name),
      employee: String(requestRow.employee_name),
      supplier: targetLabel,
      projectId,
      article,
      quantity: quantities[0],
      requestedQuantities: quantities,
      unitPrice: 0,
      subtotal: 0,
      markupPercent: Number(requestRow.markup_percent || 0),
      markupAmount: 0,
      total: 0,
      deliveryDate,
      note,
      documentText: requestText,
      printFile: String(body.printFile || "") || undefined,
    });
    const pdfBase64 = pdfDataUri.slice(pdfDataUri.indexOf(",") + 1);
    attachments.push({
      filename: `${requestNumber}.pdf`,
      contentType: "application/pdf",
      contentBase64: pdfBase64,
    });
  }
  if (Number(workflow.attach_request_gzd) && body.printFileUrl) {
    try {
      const fileUrl = new URL(String(body.printFileUrl), url.origin);
      if (
        !requestOrigins(request, url, env).has(fileUrl.origin) ||
        !fileUrl.pathname.startsWith("/api/files/")
      )
        throw new Error("ungültiger Dateipfad");
      const key = decodeURIComponent(
        fileUrl.pathname.slice("/api/files/".length),
      );
      const object = await env.FILES.get(key);
      if (!object) throw new Error("Datei nicht gefunden");
      if (object.size > 8_000_000)
        throw new Error("Datei ist grösser als 8 MB");
      attachments.push({
        filename: String(body.printFile || "gut-zum-druck"),
        contentType:
          object.httpMetadata?.contentType || "application/octet-stream",
        contentBase64: bytesToBase64(
          new Uint8Array(await object.arrayBuffer()),
        ),
      });
    } catch (error) {
      warnings.push(
        `Das GzD konnte nicht angehängt werden (${error instanceof Error ? error.message : "unbekannter Fehler"}).`,
      );
    }
  }

  const password = await decryptEmailPassword(
    env,
    db,
    sender.password_ciphertext,
  );
  const results = await Promise.allSettled(
    recipients.map((recipient) =>
      sendSmtpMessage(
        sender,
        password,
        recipient,
        subject,
        messageBody,
        attachments,
      ),
    ),
  );
  const sent = results.filter((result) => result.status === "fulfilled").length;
  const failed = results.length - sent;
  if (!sent) {
    const firstFailure = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    return json(
      {
        error:
          firstFailure?.reason instanceof Error
            ? firstFailure.reason.message
            : "Die Lieferantenmail konnte nicht versendet werden.",
      },
      { status: 502 },
    );
  }
  return json({
    ok: true,
    sent,
    failed,
    attachmentCount: attachments.length,
    warning: warnings.join(" "),
    message:
      failed > 0
        ? `${sent} Lieferantenmail(s) versendet, ${failed} fehlgeschlagen.`
        : `${sent} Lieferantenmail(s) erfolgreich versendet.`,
  });
}

async function mailAttachmentFromStoredFile(
  env: Env,
  origins: Set<string>,
  fileUrl: string,
  filename: string,
) {
  const fallbackOrigin = origins.values().next().value;
  if (!fallbackOrigin) throw new Error("ungültiger Dateipfad");
  const parsedUrl = new URL(fileUrl, fallbackOrigin);
  if (
    !origins.has(parsedUrl.origin) ||
    !parsedUrl.pathname.startsWith("/api/files/")
  )
    throw new Error("ungültiger Dateipfad");
  const key = decodeURIComponent(
    parsedUrl.pathname.slice("/api/files/".length),
  );
  const object = await env.FILES.get(key);
  if (!object) throw new Error("Datei nicht gefunden");
  if (object.size > 8_000_000) throw new Error("Datei ist grösser als 8 MB");
  return {
    filename,
    contentType: object.httpMetadata?.contentType || "application/octet-stream",
    contentBase64: bytesToBase64(new Uint8Array(await object.arrayBuffer())),
  } satisfies EmailAttachment;
}

async function sendCollectiveRequestEmails(
  body: Record<string, unknown>,
  request: Request,
  url: URL,
  env: Env,
  db: D1Database,
) {
  if (!sameOriginRequest(request, url, env))
    return json({ error: "Diese Anfrage ist nicht erlaubt." }, { status: 403 });

  const customerId = Number(body.customerId);
  const employeeId = Number(body.employeeId);
  const projectId = Number(body.projectId);
  const requestNumber = safeMailHeader(String(body.number || ""));
  const supplierToken = safeMailHeader(String(body.supplierToken || ""));
  const deliveryDate = String(body.deliveryDate || "").trim();
  const note = String(body.note || "")
    .trim()
    .slice(0, 5000);
  const rawItems = Array.isArray(body.items) ? body.items : [];
  const items = rawItems.slice(0, 30).map((rawItem) => {
    const item = rawItem as Record<string, unknown>;
    return {
      articleId: Number(item.articleId),
      quantities: (Array.isArray(item.quantities) ? item.quantities : [])
        .map(Number)
        .filter((quantity) => Number.isInteger(quantity) && quantity > 0)
        .slice(0, 5),
      printFile: String(item.printFile || "")
        .trim()
        .slice(0, 240),
      printFileUrl: String(item.printFileUrl || "").trim(),
    };
  });
  if (
    !Number.isInteger(customerId) ||
    !Number.isInteger(employeeId) ||
    !Number.isInteger(projectId) ||
    projectId <= 0 ||
    !/^AF-\d{4}-\d{3,}$/.test(requestNumber) ||
    !validKey(supplierToken) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ||
    !items.length ||
    items.length !== rawItems.length ||
    items.some(
      (item) =>
        !Number.isInteger(item.articleId) ||
        item.articleId <= 0 ||
        !item.quantities.length,
    ) ||
    new Set(items.map((item) => item.articleId)).size !== items.length
  )
    return json(
      { error: "Die Sammelanfrage ist unvollständig oder ungültig." },
      { status: 400 },
    );
  const employee = await db
    .prepare(
      "SELECT e.name, e.email AS employee_email, e.mail_to_main, c.name AS customer_name, c.email AS customer_email, c.markup_percent FROM customer_employees e JOIN customers c ON c.id = e.customer_id WHERE e.id = ? AND e.customer_id = ? AND e.active = 1",
    )
    .bind(employeeId, customerId)
    .first<Record<string, string | number | null>>();
  if (!employee)
    return json(
      { error: "Der Kundenmitarbeiter konnte nicht verifiziert werden." },
      { status: 404 },
    );
  const placeholders = items.map(() => "?").join(", ");
  const articleRows = await db
    .prepare(
      `SELECT a.id, a.sku, a.designation_1, a.designation_2, a.supplier_id, a.supplier_group_id, s.name AS supplier_name, g.name AS group_name FROM articles a LEFT JOIN suppliers s ON s.id = a.supplier_id LEFT JOIN supplier_groups g ON g.id = a.supplier_group_id WHERE a.customer_id = ? AND a.id IN (${placeholders})`,
    )
    .bind(customerId, ...items.map((item) => item.articleId))
    .all<Record<string, string | number | null>>();
  if (articleRows.results.length !== items.length)
    return json(
      { error: "Mindestens ein Artikel gehört nicht zu diesem Kunden." },
      { status: 400 },
    );
  const firstArticle = articleRows.results[0];
  const sameSupplier = articleRows.results.every(
    (row) =>
      String(row.supplier_id ?? "") ===
        String(firstArticle.supplier_id ?? "") &&
      String(row.supplier_group_id ?? "") ===
        String(firstArticle.supplier_group_id ?? ""),
  );
  if (
    !sameSupplier ||
    (firstArticle.supplier_id == null && firstArticle.supplier_group_id == null)
  )
    return json(
      {
        error:
          "Alle Artikel einer Sammelanfrage müssen denselben Lieferanten haben.",
      },
      { status: 400 },
    );
  let recipientRows: Array<Record<string, string | number | null>> = [];
  let targetLabel = "Lieferant";
  if (firstArticle.supplier_id != null) {
    const supplier = await db
      .prepare("SELECT id, name, email FROM suppliers WHERE id = ?")
      .bind(Number(firstArticle.supplier_id))
      .first<Record<string, string | number | null>>();
    if (supplier) {
      recipientRows = [supplier];
      targetLabel = String(supplier.name);
    }
  } else {
    const suppliers = await db
      .prepare(
        "SELECT id, name, email FROM suppliers WHERE group_id = ? ORDER BY name COLLATE NOCASE",
      )
      .bind(Number(firstArticle.supplier_group_id))
      .all<Record<string, string | number | null>>();
    recipientRows = suppliers.results;
    targetLabel = `Lieferantengruppe · ${String(firstArticle.group_name || "")}`;
  }
  const supplierRecipients = Array.from(
    new Set(
      recipientRows
        .map((row) =>
          String(row.email || "")
            .trim()
            .toLowerCase(),
        )
        .filter(validEmail),
    ),
  );
  const sender = await db
    .prepare(
      "SELECT * FROM email_sender_profiles WHERE active = 1 ORDER BY is_default DESC, id LIMIT 1",
    )
    .first<EmailSenderRow>();
  if (!sender?.password_ciphertext)
    return json(
      {
        error:
          "Bitte zuerst unter E-Mail-Einstellungen einen aktiven SMTP-Absender einrichten.",
      },
      { status: 400 },
    );
  const workflow = await db
    .prepare(
      "SELECT request_template, request_recipient, supplier_offer_subject, attach_request_document, attach_request_gzd FROM workflow_settings ORDER BY id LIMIT 1",
    )
    .first<Record<string, string | number | null>>();
  if (!workflow)
    return json({ error: "Die Anfragevorlage fehlt." }, { status: 500 });
  const customerRecipients = Array.from(
    new Set(
      [
        String(employee.employee_email || "")
          .trim()
          .toLowerCase(),
        Number(employee.mail_to_main)
          ? String(employee.customer_email || "")
              .trim()
              .toLowerCase()
          : "",
      ].filter(validEmail),
    ),
  );
  const recipientKind = String(workflow.request_recipient || "supplier");
  const recipients =
    recipientKind === "customer"
      ? customerRecipients
      : recipientKind === "system"
        ? [String(sender.from_email).trim().toLowerCase()].filter(validEmail)
        : supplierRecipients;
  if (!recipients.length)
    return json(
      {
        error:
          "Für den gewählten Workflow-Empfänger ist keine gültige E-Mail-Adresse hinterlegt.",
      },
      { status: 400 },
    );
  const rowsById = new Map(
    articleRows.results.map((row) => [Number(row.id), row]),
  );
  const pdfItems: StateDocumentItem[] = items.map((item) => {
    const row = rowsById.get(item.articleId)!;
    return {
      articleId: item.articleId,
      sku: String(row.sku),
      article: [
        String(row.designation_1 || ""),
        String(row.designation_2 || ""),
      ]
        .filter(Boolean)
        .join(" · "),
      quantity: item.quantities[0],
      requestedQuantities: item.quantities,
      unitPrice: 0,
      subtotal: 0,
      markupAmount: 0,
      total: 0,
      printFile: item.printFile || undefined,
      printFileUrl: item.printFileUrl || undefined,
    };
  });
  const supplierLink = `${publicAppOrigin(env, url)}/supplier-offer/${encodeURIComponent(supplierToken)}`;
  const values = {
    supplier: targetLabel,
    customer: String(employee.customer_name),
    article: `Sammelanfrage mit ${pdfItems.length} Artikeln`,
    quantity: `${pdfItems.length} Artikel`,
    quantities: "individuelle Staffelgrössen pro Artikel",
    deliveryDate,
    note: note || "Keine Bemerkung",
    project: projectId,
    requestNumber,
    supplierLink,
  };
  const requestText = renderEmailTemplate(
    String(workflow.request_template || "").replaceAll("\\n", "\n"),
    values,
  );
  const messageBody = `${requestText}\n\nSammelanfrage online beantworten:\n${supplierLink}\nAnfragenummer: ${requestNumber}`;
  const subject = renderEmailTemplate(
    String(workflow.supplier_offer_subject || "Neue Anfrage {project}"),
    values,
  );
  const attachments: EmailAttachment[] = [];
  const warnings: string[] = [];
  if (Number(workflow.attach_request_document)) {
    const pdfDataUri = await createDocumentPdfDataUri({
      number: requestNumber,
      type: "Anfrage",
      status: "Versendet",
      date: new Intl.DateTimeFormat("de-CH").format(new Date()),
      customer: String(employee.customer_name),
      employee: String(employee.name),
      supplier: targetLabel,
      projectId,
      article: `Sammelanfrage · ${pdfItems.length} Artikel`,
      quantity: pdfItems[0].quantity,
      unitPrice: 0,
      subtotal: 0,
      markupPercent: Number(employee.markup_percent || 0),
      markupAmount: 0,
      total: 0,
      deliveryDate,
      note,
      documentText: requestText,
      items: pdfItems,
    });
    attachments.push({
      filename: `${requestNumber}.pdf`,
      contentType: "application/pdf",
      contentBase64: pdfDataUri.slice(pdfDataUri.indexOf(",") + 1),
    });
  }
  if (Number(workflow.attach_request_gzd)) {
    let attachedBytes = 0;
    for (const item of pdfItems) {
      if (!item.printFile || !item.printFileUrl) continue;
      try {
        const attachment = await mailAttachmentFromStoredFile(
          env,
          requestOrigins(request, url, env),
          item.printFileUrl,
          `${item.sku}-${item.printFile}`,
        );
        const estimatedBytes = Math.ceil(
          (attachment.contentBase64.length * 3) / 4,
        );
        if (attachedBytes + estimatedBytes > 9_000_000) {
          warnings.push(
            "Weitere GzDs wurden wegen der E-Mail-Grösse ausgelassen.",
          );
          break;
        }
        attachments.push(attachment);
        attachedBytes += estimatedBytes;
      } catch (error) {
        warnings.push(
          `${item.sku}: GzD nicht angehängt (${error instanceof Error ? error.message : "Fehler"}).`,
        );
      }
    }
  }
  const password = await decryptEmailPassword(
    env,
    db,
    sender.password_ciphertext,
  );
  const results = await Promise.allSettled(
    recipients.map((recipient) =>
      sendSmtpMessage(
        sender,
        password,
        recipient,
        subject,
        messageBody,
        attachments,
      ),
    ),
  );
  const sent = results.filter((result) => result.status === "fulfilled").length;
  const failed = results.length - sent;
  if (!sent)
    return json(
      { error: "Die Sammelanfrage-Mail konnte nicht versendet werden." },
      { status: 502 },
    );
  return json({
    ok: true,
    sent,
    failed,
    warning: warnings.join(" "),
    message: `${sent} Lieferantenmail(s) erfolgreich versendet.`,
  });
}

async function sendCollectiveOfferEmails(
  body: Record<string, unknown>,
  request: Request,
  url: URL,
  env: Env,
  db: D1Database,
) {
  if (!sameOriginRequest(request, url, env))
    return json({ error: "Diese Anfrage ist nicht erlaubt." }, { status: 403 });

  const requestId = Number(body.requestId);
  const supplierToken = safeMailHeader(String(body.supplierToken || ""));
  const offerNumber = safeMailHeader(String(body.offerNumber || ""));
  const deliveryDate = String(body.deliveryDate || "").trim();
  const deliveryNote = String(body.deliveryNote || "")
    .trim()
    .slice(0, 3000);
  const supplierNote = String(body.note || "")
    .trim()
    .slice(0, 5000);
  const rawItems = Array.isArray(body.items) ? body.items : [];
  const submittedItems = rawItems.map((rawItem) => {
    const item = rawItem as Record<string, unknown>;
    const rawOptions = Array.isArray(item.options) ? item.options : [];
    return {
      articleId: Number(item.articleId),
      gzd: String(item.gzd || "")
        .trim()
        .slice(0, 240),
      gzdUrl: String(item.gzdUrl || "").trim(),
      options: rawOptions.map((rawOption) => {
        const option = rawOption as Record<string, unknown>;
        return {
          quantity: Number(option.quantity),
          unitPrice: Number(option.unitPrice),
          supplierTotal: Number(option.supplierTotal),
        };
      }),
    };
  });
  if (
    !Number.isInteger(requestId) ||
    requestId <= 0 ||
    !validKey(supplierToken) ||
    !/^AN-\d{4}-\d{3,}$/.test(offerNumber) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ||
    !submittedItems.length ||
    submittedItems.some(
      (item) =>
        !Number.isInteger(item.articleId) ||
        !item.options.length ||
        item.options.length > 5 ||
        item.options.some(
          (option) =>
            !Number.isInteger(option.quantity) ||
            option.quantity <= 0 ||
            !Number.isFinite(option.unitPrice) ||
            option.unitPrice <= 0 ||
            !Number.isFinite(option.supplierTotal) ||
            option.supplierTotal <= 0 ||
            Math.abs(
              option.unitPrice * option.quantity - option.supplierTotal,
            ) > Math.max(0.02, option.supplierTotal * 0.0001),
        ),
    )
  )
    return json(
      { error: "Die Sammelofferte ist unvollständig oder ungültig." },
      { status: 400 },
    );
  const requestRow = await db
    .prepare(
      "SELECT d.id, d.project_id, d.payload, d.supplier_id, c.name AS customer_name, c.customer_number, c.email AS customer_email, c.markup_percent, e.name AS employee_name, e.email AS employee_email, e.mail_to_main, s.email AS supplier_email FROM documents d JOIN customers c ON c.id = d.customer_id JOIN customer_employees e ON e.id = d.customer_employee_id AND e.customer_id = c.id AND e.active = 1 LEFT JOIN suppliers s ON s.id = d.supplier_id WHERE d.id = ? AND d.type = 'Anfrage' AND d.status = 'Bestätigt' AND d.supplier_token = ? LIMIT 1",
    )
    .bind(requestId, supplierToken)
    .first<Record<string, string | number | null>>();
  if (!requestRow)
    return json(
      { error: "Der einmalige Lieferantenlink ist nicht mehr gültig." },
      { status: 404 },
    );
  const requestPayload = parseJson<StateDocument>(
    String(requestRow.payload || "{}"),
    {} as StateDocument,
  );
  if (!requestPayload.items?.length)
    return json(
      { error: "Die Artikel der Sammelanfrage wurden nicht gefunden." },
      { status: 400 },
    );
  if (
    requestPayload.items.length !== submittedItems.length ||
    requestPayload.items.some((requestItem) => {
      const submitted = submittedItems.find(
        (item) => item.articleId === requestItem.articleId,
      );
      const expected = (
        requestItem.requestedQuantities ?? [requestItem.quantity]
      )
        .slice()
        .sort((left, right) => left - right);
      const offered = (submitted?.options ?? [])
        .map((option) => option.quantity)
        .sort((left, right) => left - right);
      return (
        !submitted ||
        expected.length !== offered.length ||
        expected.some((quantity, index) => quantity !== offered[index])
      );
    })
  )
    return json(
      {
        error:
          "Artikel oder Staffelgrössen stimmen nicht mit der Sammelanfrage überein.",
      },
      { status: 400 },
    );
  const customerRecipients = Array.from(
    new Set(
      [
        String(requestRow.employee_email || "")
          .trim()
          .toLowerCase(),
        Number(requestRow.mail_to_main)
          ? String(requestRow.customer_email || "")
              .trim()
              .toLowerCase()
          : "",
      ].filter(validEmail),
    ),
  );
  const sender = await db
    .prepare(
      "SELECT * FROM email_sender_profiles WHERE active = 1 ORDER BY is_default DESC, id LIMIT 1",
    )
    .first<EmailSenderRow>();
  if (!sender?.password_ciphertext)
    return json(
      { error: "Es ist kein aktiver SMTP-Absender eingerichtet." },
      { status: 400 },
    );
  const workflow = await db
    .prepare(
      "SELECT offer_template, offer_recipient, attach_offer_document, attach_offer_gzd FROM workflow_settings ORDER BY id LIMIT 1",
    )
    .first<Record<string, string | number | null>>();
  if (!workflow)
    return json({ error: "Die Angebotsvorlage fehlt." }, { status: 500 });
  const recipientKind = String(workflow.offer_recipient || "customer");
  const recipients =
    recipientKind === "supplier"
      ? [
          String(requestRow.supplier_email || "")
            .trim()
            .toLowerCase(),
        ].filter(validEmail)
      : recipientKind === "system"
        ? [String(sender.from_email).trim().toLowerCase()].filter(validEmail)
        : customerRecipients;
  if (!recipients.length)
    return json(
      {
        error:
          "Für den gewählten Workflow-Empfänger ist keine gültige E-Mail-Adresse hinterlegt.",
      },
      { status: 400 },
    );
  const markupPercent = Number(requestRow.markup_percent || 0);
  const offerItems: StateDocumentItem[] = requestPayload.items.map(
    (requestItem) => {
      const submitted = submittedItems.find(
        (item) => item.articleId === requestItem.articleId,
      )!;
      const firstOption = submitted.options[0];
      const subtotal = firstOption.supplierTotal;
      const markupAmount = (subtotal * markupPercent) / 100;
      return {
        ...requestItem,
        quantity: firstOption.quantity,
        unitPrice: firstOption.unitPrice,
        subtotal,
        markupAmount,
        total: subtotal + markupAmount,
        supplierGzd: submitted.gzd || undefined,
        supplierGzdUrl:
          submitted.gzd === requestItem.printFile
            ? requestItem.printFileUrl
            : submitted.gzdUrl || undefined,
        gzdStatus: submitted.gzd ? "In Prüfung" : undefined,
        offerOptions: submitted.options,
      };
    },
  );
  const subtotal = offerItems.reduce((sum, item) => sum + item.subtotal, 0);
  const markupAmount = (subtotal * markupPercent) / 100;
  const total = subtotal + markupAmount;
  const projectId = Number(
    requestRow.project_id || requestPayload.projectId || requestId,
  );
  const portalUrl = `${publicAppOrigin(env, url)}/${encodeURIComponent(String(requestRow.customer_number))}`;
  const values = {
    supplier: requestPayload.supplier || "Lieferant",
    customer: String(requestRow.customer_name),
    article: `Sammelofferte mit ${offerItems.length} Artikeln`,
    quantity: `${offerItems.length} Artikel`,
    quantities: "individuelle Staffelgrössen pro Artikel",
    deliveryDate,
    note: deliveryNote || supplierNote || "Keine Bemerkung",
    project: projectId,
    total: total.toFixed(2),
    offerNumber,
    portalUrl,
  };
  const offerText = renderEmailTemplate(
    String(workflow.offer_template || "").replaceAll("\\n", "\n"),
    values,
  );
  const messageBody = `${offerText}\n\nSammelofferte im Kundenportal öffnen:\n${portalUrl}\nAngebotsnummer: ${offerNumber}`;
  const attachments: EmailAttachment[] = [];
  const warnings: string[] = [];
  if (Number(workflow.attach_offer_document)) {
    const pdfDataUri = await createDocumentPdfDataUri({
      number: offerNumber,
      type: "Angebot",
      status: "Offen",
      date: new Intl.DateTimeFormat("de-CH").format(new Date()),
      customer: String(requestRow.customer_name),
      employee: String(requestRow.employee_name),
      supplier: requestPayload.supplier,
      projectId,
      article: `Sammelofferte · ${offerItems.length} Artikel`,
      quantity: offerItems[0].quantity,
      unitPrice: offerItems[0].unitPrice,
      subtotal,
      markupPercent,
      markupAmount,
      total,
      deliveryDate: requestPayload.deliveryDate,
      supplierDeliveryDate: deliveryDate,
      supplierDeliveryNote: deliveryNote || undefined,
      note: supplierNote,
      documentText: offerText,
      items: offerItems,
    });
    attachments.push({
      filename: `${offerNumber}.pdf`,
      contentType: "application/pdf",
      contentBase64: pdfDataUri.slice(pdfDataUri.indexOf(",") + 1),
    });
  }
  if (Number(workflow.attach_offer_gzd)) {
    let attachedBytes = 0;
    for (const item of offerItems) {
      if (!item.supplierGzd || !item.supplierGzdUrl) continue;
      try {
        const attachment = await mailAttachmentFromStoredFile(
          env,
          requestOrigins(request, url, env),
          item.supplierGzdUrl,
          `${item.sku}-${item.supplierGzd}`,
        );
        const estimatedBytes = Math.ceil(
          (attachment.contentBase64.length * 3) / 4,
        );
        if (attachedBytes + estimatedBytes > 9_000_000) {
          warnings.push(
            "Weitere GzDs wurden wegen der E-Mail-Grösse ausgelassen.",
          );
          break;
        }
        attachments.push(attachment);
        attachedBytes += estimatedBytes;
      } catch (error) {
        warnings.push(
          `${item.sku}: GzD nicht angehängt (${error instanceof Error ? error.message : "Fehler"}).`,
        );
      }
    }
  }
  const password = await decryptEmailPassword(
    env,
    db,
    sender.password_ciphertext,
  );
  const results = await Promise.allSettled(
    recipients.map((recipient) =>
      sendSmtpMessage(
        sender,
        password,
        recipient,
        `Ihre Sammelofferte ${offerNumber}`,
        messageBody,
        attachments,
      ),
    ),
  );
  const sent = results.filter((result) => result.status === "fulfilled").length;
  if (!sent)
    return json(
      { error: "Die Sammelofferte-Mail konnte nicht versendet werden." },
      { status: 502 },
    );
  return json({
    ok: true,
    sent,
    failed: results.length - sent,
    attachmentCount: attachments.length,
    warning: warnings.join(" "),
    message: `${sent} Kundenmail(s) erfolgreich versendet.`,
  });
}

async function sendOfferEmails(
  body: Record<string, unknown>,
  request: Request,
  url: URL,
  env: Env,
  db: D1Database,
) {
  if (!sameOriginRequest(request, url, env))
    return json({ error: "Diese Anfrage ist nicht erlaubt." }, { status: 403 });

  const requestId = Number(body.requestId);
  const supplierToken = safeMailHeader(String(body.supplierToken || ""));
  const offerNumber = safeMailHeader(String(body.offerNumber || ""));
  const deliveryDate = String(body.deliveryDate || "").trim();
  const deliveryNote = String(body.deliveryNote || "")
    .trim()
    .slice(0, 3000);
  const supplierNote = String(body.note || "")
    .trim()
    .slice(0, 5000);
  const rawOptions = Array.isArray(body.options) ? body.options : [];
  const options = rawOptions.map((option) => {
    const row = option as Record<string, unknown>;
    return {
      quantity: Number(row.quantity),
      unitPrice: Number(row.unitPrice),
      supplierTotal: Number(row.supplierTotal),
    };
  });
  if (
    !Number.isInteger(requestId) ||
    requestId <= 0 ||
    !validKey(supplierToken) ||
    !/^AN-\d{4}-\d{3,}$/.test(offerNumber) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ||
    !options.length ||
    options.length > 5 ||
    options.some(
      (option) =>
        !Number.isInteger(option.quantity) ||
        option.quantity <= 0 ||
        !Number.isFinite(option.unitPrice) ||
        option.unitPrice <= 0 ||
        !Number.isFinite(option.supplierTotal) ||
        option.supplierTotal <= 0 ||
        Math.abs(option.unitPrice * option.quantity - option.supplierTotal) >
          Math.max(0.02, option.supplierTotal * 0.0001),
    )
  )
    return json(
      { error: "Die Angebotsdaten für den Mailversand sind unvollständig." },
      { status: 400 },
    );

  const requestRow = await db
    .prepare(
      "SELECT d.id, d.document_number, d.customer_id, d.customer_employee_id, d.project_id, d.supplier_id, d.requested_quantities_json, d.payload, c.name AS customer_name, c.customer_number, c.email AS customer_email, c.markup_percent, e.name AS employee_name, e.email AS employee_email, e.mail_to_main, a.id AS article_id, a.sku, a.designation_1, a.designation_2, s.name AS supplier_name, s.email AS supplier_email FROM documents d JOIN customers c ON c.id = d.customer_id JOIN customer_employees e ON e.id = d.customer_employee_id AND e.customer_id = c.id AND e.active = 1 LEFT JOIN document_lines dl ON dl.document_id = d.id LEFT JOIN articles a ON a.id = dl.article_id LEFT JOIN suppliers s ON s.id = d.supplier_id WHERE d.id = ? AND d.type = 'Anfrage' AND d.status = 'Bestätigt' AND d.supplier_token = ? LIMIT 1",
    )
    .bind(requestId, supplierToken)
    .first<Record<string, string | number | null>>();
  if (!requestRow)
    return json(
      { error: "Der einmalige Lieferantenlink ist nicht mehr gültig." },
      { status: 404 },
    );
  const requestPayload = parseJson<StateDocument>(
    String(requestRow.payload || "{}"),
    {} as StateDocument,
  );
  const storedRequestedQuantities = parseJson<number[]>(
    String(requestRow.requested_quantities_json || "[]"),
    [],
  );
  const expectedQuantities = (
    storedRequestedQuantities.length
      ? storedRequestedQuantities
      : requestPayload.requestedQuantities?.length
        ? requestPayload.requestedQuantities
        : [requestPayload.quantity]
  )
    .filter((quantity) => Number.isInteger(quantity) && quantity > 0)
    .sort((left, right) => left - right);
  const offeredQuantities = options
    .map((option) => option.quantity)
    .sort((left, right) => left - right);
  if (
    expectedQuantities.length !== offeredQuantities.length ||
    expectedQuantities.some(
      (quantity, index) => quantity !== offeredQuantities[index],
    )
  )
    return json(
      {
        error:
          "Die angebotenen Staffelmengen stimmen nicht mit der Anfrage überein.",
      },
      { status: 400 },
    );

  const customerRecipients = Array.from(
    new Set(
      [
        String(requestRow.employee_email || "")
          .trim()
          .toLowerCase(),
        Number(requestRow.mail_to_main)
          ? String(requestRow.customer_email || "")
              .trim()
              .toLowerCase()
          : "",
      ].filter(validEmail),
    ),
  );
  const sender = await db
    .prepare(
      "SELECT * FROM email_sender_profiles WHERE active = 1 ORDER BY is_default DESC, id LIMIT 1",
    )
    .first<EmailSenderRow>();
  if (!sender?.password_ciphertext)
    return json(
      {
        error:
          "Bitte zuerst unter E-Mail-Einstellungen einen aktiven SMTP-Absender einrichten.",
      },
      { status: 400 },
    );
  const workflow = await db
    .prepare(
      "SELECT offer_template, offer_recipient, attach_offer_document, attach_offer_gzd FROM workflow_settings ORDER BY id LIMIT 1",
    )
    .first<Record<string, string | number | null>>();
  if (!workflow)
    return json(
      { error: "Die Angebotsvorlage wurde nicht gefunden." },
      { status: 500 },
    );
  const recipientKind = String(workflow.offer_recipient || "customer");
  const recipients =
    recipientKind === "supplier"
      ? [
          String(requestRow.supplier_email || "")
            .trim()
            .toLowerCase(),
        ].filter(validEmail)
      : recipientKind === "system"
        ? [String(sender.from_email).trim().toLowerCase()].filter(validEmail)
        : customerRecipients;
  if (!recipients.length)
    return json(
      {
        error:
          "Für den gewählten Workflow-Empfänger ist keine gültige E-Mail-Adresse hinterlegt.",
      },
      { status: 400 },
    );

  const article = [
    String(requestRow.designation_1 || requestPayload.article || ""),
    String(requestRow.designation_2 || ""),
  ]
    .filter(Boolean)
    .join(" · ");
  const markupPercent = Number(requestRow.markup_percent || 0);
  const firstOption = options[0];
  const subtotal = firstOption.supplierTotal;
  const markupAmount = (subtotal * markupPercent) / 100;
  const total = subtotal + markupAmount;
  const projectId = Number(
    requestRow.project_id || requestPayload.projectId || requestId,
  );
  const portalUrl = `${publicAppOrigin(env, url)}/${encodeURIComponent(String(requestRow.customer_number))}`;
  const values = {
    supplier: String(
      requestRow.supplier_name || requestPayload.supplier || "Lieferant",
    ),
    customer: String(requestRow.customer_name),
    article,
    quantity: firstOption.quantity,
    quantities: options.map((option) => `${option.quantity} Stück`).join(", "),
    deliveryDate,
    note: deliveryNote || supplierNote || "Keine Bemerkung",
    project: projectId,
    total: total.toFixed(2),
    offerNumber,
    portalUrl,
  };
  const offerText = renderEmailTemplate(
    String(workflow.offer_template || "").replaceAll("\\n", "\n"),
    values,
  );
  const messageBody = offerText.includes(portalUrl)
    ? `${offerText}\n\nAngebotsnummer: ${offerNumber}`
    : `${offerText}\n\nAngebot im Kundenportal öffnen:\n${portalUrl}\nAngebotsnummer: ${offerNumber}`;
  const subject = `Ihr Angebot ${offerNumber} für ${article}`;

  const requestedGzdName = String(body.gzd || "")
    .trim()
    .slice(0, 240);
  let requestedGzdUrl = String(body.gzdUrl || "").trim();
  if (requestedGzdName && requestedGzdName === requestPayload.printFile)
    requestedGzdUrl = requestPayload.printFileUrl || requestedGzdUrl;
  const attachments: EmailAttachment[] = [];
  const warnings: string[] = [];
  if (Number(workflow.attach_offer_document)) {
    const pdfDataUri = await createDocumentPdfDataUri({
      number: offerNumber,
      type: "Angebot",
      status: "Offen",
      date: new Intl.DateTimeFormat("de-CH").format(new Date()),
      customer: String(requestRow.customer_name),
      employee: String(requestRow.employee_name),
      supplier: String(
        requestRow.supplier_name || requestPayload.supplier || "Lieferant",
      ),
      projectId,
      article,
      quantity: firstOption.quantity,
      unitPrice: firstOption.unitPrice,
      subtotal,
      markupPercent,
      markupAmount,
      total,
      deliveryDate: requestPayload.deliveryDate,
      supplierDeliveryDate: deliveryDate,
      supplierDeliveryNote: deliveryNote || undefined,
      note: supplierNote,
      documentText: offerText,
      printFile: requestPayload.printFile,
      supplierGzd: requestedGzdName || undefined,
      gzdStatus: requestedGzdName ? "In Prüfung" : undefined,
      offerOptions: options,
    });
    attachments.push({
      filename: `${offerNumber}.pdf`,
      contentType: "application/pdf",
      contentBase64: pdfDataUri.slice(pdfDataUri.indexOf(",") + 1),
    });
  }
  if (Number(workflow.attach_offer_gzd) && requestedGzdName) {
    if (requestedGzdUrl) {
      try {
        attachments.push(
          await mailAttachmentFromStoredFile(
            env,
            requestOrigins(request, url, env),
            requestedGzdUrl,
            requestedGzdName,
          ),
        );
      } catch (error) {
        warnings.push(
          `Das GzD konnte nicht angehängt werden (${error instanceof Error ? error.message : "unbekannter Fehler"}).`,
        );
      }
    } else warnings.push("Für das ausgewählte GzD ist keine Datei verfügbar.");
  }

  const password = await decryptEmailPassword(
    env,
    db,
    sender.password_ciphertext,
  );
  const results = await Promise.allSettled(
    recipients.map((recipient) =>
      sendSmtpMessage(
        sender,
        password,
        recipient,
        subject,
        messageBody,
        attachments,
      ),
    ),
  );
  const sent = results.filter((result) => result.status === "fulfilled").length;
  const failed = results.length - sent;
  if (!sent) {
    const firstFailure = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    return json(
      {
        error:
          firstFailure?.reason instanceof Error
            ? firstFailure.reason.message
            : "Die Angebotsmail konnte nicht versendet werden.",
      },
      { status: 502 },
    );
  }
  return json({
    ok: true,
    sent,
    failed,
    attachmentCount: attachments.length,
    warning: warnings.join(" "),
    message:
      failed > 0
        ? `${sent} Kundenmail(s) versendet, ${failed} fehlgeschlagen.`
        : `${sent} Kundenmail(s) erfolgreich versendet.`,
  });
}

async function sendOrderEmail(
  body: Record<string, unknown>,
  request: Request,
  url: URL,
  env: Env,
  db: D1Database,
) {
  if (!sameOriginRequest(request, url, env))
    return json({ error: "Diese Anfrage ist nicht erlaubt." }, { status: 403 });

  const offerId = Number(body.offerId);
  const orderNumber = safeMailHeader(String(body.orderNumber || ""));
  const quantity = Number(body.quantity);
  const rawItemQuantities =
    body.itemQuantities && typeof body.itemQuantities === "object"
      ? (body.itemQuantities as Record<string, unknown>)
      : undefined;
  if (
    !Number.isInteger(offerId) ||
    offerId <= 0 ||
    !/^BE-\d{4}-\d{3,}$/.test(orderNumber)
  )
    return json(
      { error: "Die Bestelldaten sind unvollständig." },
      { status: 400 },
    );
  const offerRow = await db
    .prepare(
      "SELECT d.id, d.project_id, d.payload, d.supplier_id, c.name AS customer_name, c.email AS customer_email, e.name AS employee_name, e.email AS employee_email, e.mail_to_main, s.email AS supplier_email FROM documents d JOIN customers c ON c.id = d.customer_id LEFT JOIN customer_employees e ON e.id = d.customer_employee_id LEFT JOIN suppliers s ON s.id = d.supplier_id WHERE d.id = ? AND d.type = 'Angebot' AND d.status = 'Bestätigt' LIMIT 1",
    )
    .bind(offerId)
    .first<Record<string, string | number | null>>();
  if (!offerRow)
    return json(
      { error: "Das offene Angebot wurde nicht gefunden." },
      { status: 404 },
    );
  const offer = parseJson<StateDocument>(
    String(offerRow.payload || "{}"),
    {} as StateDocument,
  );
  const workflow = await db
    .prepare(
      "SELECT order_template, order_recipient FROM workflow_settings ORDER BY id LIMIT 1",
    )
    .first<Record<string, string | number | null>>();
  const sender = await db
    .prepare(
      "SELECT * FROM email_sender_profiles WHERE active = 1 ORDER BY is_default DESC, id LIMIT 1",
    )
    .first<EmailSenderRow>();
  if (!sender?.password_ciphertext)
    return json(
      { error: "Es ist kein aktiver SMTP-Absender eingerichtet." },
      { status: 400 },
    );
  const customerRecipients = Array.from(
    new Set(
      [
        String(offerRow.employee_email || "")
          .trim()
          .toLowerCase(),
        Number(offerRow.mail_to_main)
          ? String(offerRow.customer_email || "")
              .trim()
              .toLowerCase()
          : "",
      ].filter(validEmail),
    ),
  );
  const recipientKind = String(workflow?.order_recipient || "system");
  const recipients =
    recipientKind === "customer"
      ? customerRecipients
      : recipientKind === "supplier"
        ? [
            String(offerRow.supplier_email || "")
              .trim()
              .toLowerCase(),
          ].filter(validEmail)
        : [
            String(sender.from_email || "")
              .trim()
              .toLowerCase(),
          ].filter(validEmail);
  if (!recipients.length)
    return json(
      {
        error:
          "Für den gewählten Workflow-Empfänger ist keine gültige E-Mail-Adresse hinterlegt.",
      },
      { status: 400 },
    );
  let orderItems: StateDocumentItem[] | undefined;
  let selectedOption:
    { quantity: number; unitPrice: number; supplierTotal?: number } | undefined;
  if (offer.items?.length) {
    if (!rawItemQuantities)
      return json(
        { error: "Die ausgewählten Artikelmengen fehlen." },
        { status: 400 },
      );
    if (
      offer.items.some((item) => {
        const selectedQuantity = Number(
          rawItemQuantities[String(item.articleId)],
        );
        return !item.offerOptions?.some(
          (offerOption) => offerOption.quantity === selectedQuantity,
        );
      })
    )
      return json(
        { error: "Mindestens eine gewählte Angebotsstaffel ist ungültig." },
        { status: 400 },
      );
    orderItems = offer.items.map((item) => {
      const selectedQuantity = Number(
        rawItemQuantities[String(item.articleId)],
      );
      const option = item.offerOptions!.find(
        (offerOption) => offerOption.quantity === selectedQuantity,
      )!;
      const subtotal =
        option.supplierTotal ?? option.quantity * option.unitPrice;
      return {
        ...item,
        quantity: option.quantity,
        unitPrice: option.unitPrice,
        subtotal,
        markupAmount: 0,
        total: subtotal,
        requestedQuantities: undefined,
        offerOptions: undefined,
      };
    });
    selectedOption = {
      quantity: orderItems[0].quantity,
      unitPrice: orderItems[0].unitPrice,
      supplierTotal: orderItems[0].subtotal,
    };
  } else {
    selectedOption = offer.offerOptions?.find(
      (option) => option.quantity === quantity,
    );
    if (!selectedOption)
      return json(
        { error: "Die gewählte Angebotsstaffel ist ungültig." },
        { status: 400 },
      );
  }
  const subtotal = orderItems?.length
    ? orderItems.reduce((sum, item) => sum + item.subtotal, 0)
    : (selectedOption.supplierTotal ??
      selectedOption.quantity * selectedOption.unitPrice);
  const projectId = Number(offerRow.project_id || offer.projectId || offerId);
  const supplierReference = safeMailHeader(
    String(offer.supplierReference || ""),
  ).slice(0, 160);
  const values = {
    supplier: offer.supplier || "Lieferant",
    customer: String(offerRow.customer_name),
    article: orderItems?.length
      ? `Sammelbestellung mit ${orderItems.length} Artikeln`
      : offer.article,
    quantity: orderItems?.length
      ? `${orderItems.length} Artikel`
      : selectedOption.quantity,
    deliveryDate:
      offer.supplierDeliveryDate || offer.deliveryDate || "auf Anfrage",
    note: offer.supplierDeliveryNote || offer.supplierNote || "",
    project: projectId,
    total: subtotal.toFixed(2),
    orderNumber,
    supplierReference,
  };
  const orderText = renderEmailTemplate(
    String(workflow?.order_template || "").replaceAll("\\n", "\n"),
    values,
  );
  const orderDocumentText = [
    orderText,
    supplierReference ? `Lieferantenreferenz: ${supplierReference}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const pdfDataUri = await createDocumentPdfDataUri({
    number: orderNumber,
    type: "Bestellung",
    status: "Versendet",
    date: new Intl.DateTimeFormat("de-CH").format(new Date()),
    customer: String(offerRow.customer_name),
    employee: String(offerRow.employee_name || "Kundenportal"),
    supplier: offer.supplier,
    projectId,
    article: orderItems?.length
      ? `Sammelbestellung · ${orderItems.length} Artikel`
      : offer.article,
    quantity: selectedOption.quantity,
    unitPrice: selectedOption.unitPrice,
    subtotal,
    markupPercent: 0,
    markupAmount: 0,
    total: subtotal,
    supplierDeliveryDate: offer.supplierDeliveryDate,
    supplierDeliveryNote: offer.supplierDeliveryNote,
    note: offer.supplierNote,
    documentText: orderDocumentText,
    printFile: offer.printFile,
    supplierGzd: offer.supplierGzd,
    items: orderItems,
  });
  const messageBody = `${orderDocumentText}\n\nDie Bestellung wurde vom Kunden im Kundenportal ausgelöst.\nBestellnummer: ${orderNumber}\nProjekt: ${projectId}`;
  const password = await decryptEmailPassword(
    env,
    db,
    sender.password_ciphertext,
  );
  await Promise.all(
    recipients.map((recipient) =>
      sendSmtpMessage(
        sender,
        password,
        recipient,
        `Neue Kundenbestellung ${orderNumber} · ${String(offerRow.customer_name)}`,
        messageBody,
        [
          {
            filename: `${orderNumber}.pdf`,
            contentType: "application/pdf",
            contentBase64: pdfDataUri.slice(pdfDataUri.indexOf(",") + 1),
          },
        ],
      ),
    ),
  );
  return json({
    ok: true,
    message: `Der Bestellungsbeleg wurde an ${recipients.join(", ")} gesendet.`,
  });
}

async function readFullState(db: D1Database) {
  const revision = (await meta(db, "portal_revision")) ?? "0";
  const directory = await readDirectory(db);
  const initialized = Boolean(
    await db
      .prepare("SELECT value FROM app_meta WHERE key = ?")
      .bind("full_state_seeded")
      .first(),
  );
  const [
    articleRows,
    stockRows,
    templateRows,
    documentRows,
    optionRows,
    backendRows,
    workflowRow,
  ] = await Promise.all([
    db
      .prepare(
        "SELECT a.id, a.sku, a.designation_1, a.designation_2, a.customer_id, a.supplier_id, a.supplier_group_id, a.stock, a.reorder_point, a.unit_price, s.name AS supplier_name, g.name AS group_name FROM articles a LEFT JOIN suppliers s ON s.id = a.supplier_id LEFT JOIN supplier_groups g ON g.id = a.supplier_group_id ORDER BY a.designation_1, a.designation_2",
      )
      .all<Record<string, string | number | null>>(),
    db
      .prepare(
        "SELECT id, article_id, occurred_at, change, stock_after, reason FROM stock_events ORDER BY occurred_at DESC, id DESC",
      )
      .all<Record<string, string | number>>(),
    db
      .prepare(
        "SELECT id, article_id, file_name, object_key, uploaded_at FROM gzd_templates ORDER BY uploaded_at DESC, id DESC",
      )
      .all<Record<string, string | number>>(),
    db
      .prepare("SELECT * FROM documents ORDER BY issued_at DESC, id DESC")
      .all<Record<string, string | number | null>>(),
    db
      .prepare(
        "SELECT document_id, quantity, supplier_unit_price, supplier_total FROM document_offer_options ORDER BY quantity",
      )
      .all<Record<string, number>>(),
    db
      .prepare(
        "SELECT id, name, email, role, active FROM backend_users ORDER BY name",
      )
      .all<Record<string, string | number>>(),
    db
      .prepare("SELECT * FROM workflow_settings ORDER BY id LIMIT 1")
      .first<Record<string, string | number>>(),
  ]);
  const stockByArticle = new Map<
    number,
    Array<{ date: string; change: number; stock: number; reason: string }>
  >();
  for (const row of stockRows.results) {
    const articleId = Number(row.article_id);
    stockByArticle.set(articleId, [
      ...(stockByArticle.get(articleId) ?? []),
      {
        date: String(row.occurred_at),
        change: Number(row.change),
        stock: Number(row.stock_after),
        reason: String(row.reason),
      },
    ]);
  }
  const templatesByArticle = new Map<
    number,
    Array<{ id: number; file: string; addedAt: string; url?: string }>
  >();
  for (const row of templateRows.results) {
    const articleId = Number(row.article_id);
    const objectKey = String(row.object_key);
    templatesByArticle.set(articleId, [
      ...(templatesByArticle.get(articleId) ?? []),
      {
        id: Number(row.id),
        file: String(row.file_name),
        addedAt: String(row.uploaded_at),
        url: objectKey.startsWith("/api/files/") ? objectKey : undefined,
      },
    ]);
  }
  const optionsByDocument = new Map<
    number,
    Array<{ quantity: number; unitPrice: number; supplierTotal: number }>
  >();
  for (const row of optionRows.results) {
    const documentId = Number(row.document_id);
    optionsByDocument.set(documentId, [
      ...(optionsByDocument.get(documentId) ?? []),
      {
        quantity: Number(row.quantity),
        unitPrice: Number(row.supplier_unit_price),
        supplierTotal: Number(row.supplier_total),
      },
    ]);
  }
  const articles = articleRows.results.map((row) => ({
    id: Number(row.id),
    sku: String(row.sku),
    designation1: String(row.designation_1),
    designation2: String(row.designation_2),
    name: [String(row.designation_1), String(row.designation_2)]
      .filter(Boolean)
      .join(" · "),
    customerId: row.customer_id == null ? undefined : Number(row.customer_id),
    supplier: row.group_name
      ? `group:${row.group_name}`
      : row.supplier_name
        ? String(row.supplier_name)
        : "Nicht zugeordnet",
    stock: Number(row.stock),
    minimum: Number(row.reorder_point),
    unitPrice: Number(row.unit_price),
    stockHistory: stockByArticle.get(Number(row.id)) ?? [],
    templates: templatesByArticle.get(Number(row.id)) ?? [],
  }));
  const documents = documentRows.results.map((row) => {
    const payload = parseJson<StateDocument>(
      String(row.payload ?? "{}"),
      {} as StateDocument,
    );
    return {
      ...payload,
      id: Number(row.id),
      number: String(row.document_number),
      type: String(row.type),
      status: String(row.status),
      customerId:
        row.customer_id == null ? payload.customerId : Number(row.customer_id),
      employeeId:
        row.customer_employee_id == null
          ? undefined
          : Number(row.customer_employee_id),
      supplierId: row.supplier_id == null ? undefined : Number(row.supplier_id),
      projectId: row.project_id == null ? undefined : Number(row.project_id),
      subtotal: Number(row.subtotal),
      markupPercent: Number(row.markup_percent),
      markupAmount: Number(row.markup_amount),
      total: Number(row.total),
      date: String(row.issued_at),
      supplierToken:
        row.supplier_token == null ? undefined : String(row.supplier_token),
      deliveryDate:
        row.delivery_date == null ? undefined : String(row.delivery_date),
      supplierLeadTime:
        row.supplier_lead_time == null
          ? undefined
          : String(row.supplier_lead_time),
      supplierDeliveryDate:
        row.supplier_delivery_date == null
          ? undefined
          : String(row.supplier_delivery_date),
      supplierDeliveryNote:
        row.supplier_delivery_note == null
          ? undefined
          : String(row.supplier_delivery_note),
      supplierReference:
        row.supplier_reference == null
          ? payload.supplierReference
          : String(row.supplier_reference),
      bindingDeliveryConfirmationDue:
        row.binding_delivery_confirmation_due == null
          ? undefined
          : String(row.binding_delivery_confirmation_due),
      requestedQuantities: parseJson<number[]>(
        String(row.requested_quantities_json ?? "[]"),
        payload.requestedQuantities ?? [],
      ),
      note: row.note == null ? undefined : String(row.note),
      requestText:
        row.request_text == null ? undefined : String(row.request_text),
      documentText:
        row.document_text == null ? undefined : String(row.document_text),
      supplierNote:
        row.supplier_note == null ? undefined : String(row.supplier_note),
      attachDocument: Boolean(row.attach_document),
      attachGzd: Boolean(row.attach_gzd),
      printFile:
        row.print_file_key == null ? undefined : String(row.print_file_key),
      supplierGzd:
        row.supplier_gzd_key == null ? undefined : String(row.supplier_gzd_key),
      gzdStatus:
        row.gzd_status == null
          ? undefined
          : (String(row.gzd_status) as StateDocument["gzdStatus"]),
      offerOptions:
        optionsByDocument.get(Number(row.id)) ?? payload.offerOptions,
    } as StateDocument;
  });
  const workflowSettings = workflowRow
    ? {
        requestTemplate: String(workflowRow.request_template),
        offerTemplate: String(workflowRow.offer_template),
        orderTemplate: String(workflowRow.order_template),
        confirmationTemplate: String(workflowRow.confirmation_template),
        reorderPointSubject: String(
          workflowRow.reorder_point_subject ??
            "Meldebestand erreicht: {sku} · {article}",
        ),
        reorderPointTemplate: String(
          workflowRow.reorder_point_template ??
            "Guten Tag {customer},\\n\\nder Meldebestand für den Artikel {sku} · {article} wurde erreicht.\\n\\nAktueller Bestand: {stock} Stück\\nMeldebestand: {minimum} Stück\\n\\nBitte prüfen Sie eine Nachbestellung.\\n\\nFreundliche Grüsse\\nPrintcenter",
        ).replaceAll("\\n", "\n"),
        requestRecipient: String(workflowRow.request_recipient ?? "supplier"),
        offerRecipient: String(workflowRow.offer_recipient ?? "customer"),
        orderRecipient: String(workflowRow.order_recipient ?? "system"),
        confirmationRecipient: String(
          workflowRow.confirmation_recipient ?? "customer",
        ),
        reorderPointRecipient: String(
          workflowRow.reorder_point_recipient ?? "customer",
        ),
        employeeLoginSubject: String(
          workflowRow.employee_login_subject ??
            "Ihr Zugang zum Printcenter von {company}",
        ),
        employeeLoginTemplate: String(
          workflowRow.employee_login_template ??
            "Guten Tag {salutation} {lastName},\\n\\nIhr persönlicher Zugang zum Kundenportal von {company} ist eingerichtet.\\n\\nPortal: {portalUrl}\\nLogin: {email}\\nPasswort: {password}\\n\\nBitte bewahren Sie diese Zugangsdaten sicher auf.\\n\\nFreundliche Grüsse\\nPrintcenter",
        ).replaceAll("\\n", "\n"),
        customerPasswordResetSubject: String(
          workflowRow.customer_password_reset_subject ??
            "Passwort für Ihr Printcenter-Kundenportal zurücksetzen",
        ),
        customerPasswordResetTemplate: String(
          workflowRow.customer_password_reset_template ??
            "Guten Tag {salutation} {lastName},\\n\\nüber den folgenden Link können Sie Ihr Passwort für das Kundenportal von {company} neu setzen:\\n\\n{resetUrl}\\n\\nDer Link ist {expiresIn} gültig und kann nur einmal verwendet werden. Falls Sie diese Änderung nicht angefordert haben, können Sie diese E-Mail ignorieren.\\n\\nFreundliche Grüsse\\nPrintcenter",
        ).replaceAll("\\n", "\n"),
        backendPasswordResetSubject: String(
          workflowRow.backend_password_reset_subject ??
            "Passwort für Printcenter zurücksetzen",
        ),
        backendPasswordResetTemplate: String(
          workflowRow.backend_password_reset_template ??
            "Guten Tag {name},\\n\\nüber den folgenden Link können Sie Ihr Passwort für das Printcenter-Backend neu setzen:\\n\\n{resetUrl}\\n\\nDer Link ist {expiresIn} gültig und kann nur einmal verwendet werden. Falls Sie diese Änderung nicht angefordert haben, können Sie diese E-Mail ignorieren.\\n\\nFreundliche Grüsse\\nPrintcenter",
        ).replaceAll("\\n", "\n"),
        supplierOfferSubject: String(workflowRow.supplier_offer_subject),
        offerEmail: String(workflowRow.offer_email),
        orderEmail: String(workflowRow.order_email),
        attachRequestDocument: Boolean(workflowRow.attach_request_document),
        attachRequestGzd: Boolean(workflowRow.attach_request_gzd),
        attachOfferDocument: Boolean(workflowRow.attach_offer_document),
        attachOfferGzd: Boolean(workflowRow.attach_offer_gzd),
        attachOrderDocument: Boolean(workflowRow.attach_order_document),
        attachOrderGzd: Boolean(workflowRow.attach_order_gzd),
        attachConfirmationDocument: Boolean(
          workflowRow.attach_confirmation_document,
        ),
        attachConfirmationGzd: Boolean(workflowRow.attach_confirmation_gzd),
      }
    : undefined;
  return {
    initialized,
    revision,
    ...directory,
    articles,
    documents,
    backendUsers: backendRows.results.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      email: String(row.email),
      role: String(row.role),
      password: "",
      active: Boolean(row.active),
    })),
    workflowSettings,
  };
}

function bumpRevision(db: D1Database) {
  return db
    .prepare(
      "INSERT OR REPLACE INTO app_meta(key,value) VALUES('portal_revision',?)",
    )
    .bind(randomKey());
}
async function replaceFullState(db: D1Database, state: FullState) {
  const existing = await db
    .prepare("SELECT id,customer_id,password_hash FROM customer_employees")
    .all<Account>();
  const users = await db
    .prepare("SELECT id,password_hash FROM backend_users")
    .all<Account>();
  if (!state.backendUsers.some((u) => u.active && u.role === "Admin"))
    throw new Error("Administrator fehlt");
  const passwordFor = async (p: string | undefined, row?: Account) =>
    p ? hashPassword(p) : row?.password_hash || "!reset-required";
  const articleColumns = await db
    .prepare("PRAGMA table_info(articles)")
    .all<{ name: string }>();
  const hasLegacyArticleName = articleColumns.results.some(
    (column) => column.name === "name",
  );
  const statements: D1PreparedStatement[] = [];
  // Fail the entire batch on a concurrent portal write (auth_v2 is a unique key).
  statements.push(
    db
      .prepare(
        "INSERT INTO app_meta(key,value) SELECT 'auth_v2','conflict' WHERE COALESCE((SELECT value FROM app_meta WHERE key='portal_revision'),'0')<>?",
      )
      .bind(state.revision ?? ""),
  );
  for (const table of [
    "document_attachments",
    "document_offer_options",
    "document_lines",
    "documents",
    "projects",
    "gzd_templates",
    "stock_events",
    "articles",
    "customer_accounts",
    "customer_employees",
    "suppliers",
    "supplier_groups",
    "customers",
    "backend_users",
    "workflow_settings",
  ])
    statements.push(db.prepare(`DELETE FROM ${table}`));
  const groupIds = new Map(
    state.groups.map((name, index) => [name, index + 1]),
  );
  for (const [name, id] of groupIds)
    statements.push(
      db
        .prepare("INSERT INTO supplier_groups (id, name) VALUES (?, ?)")
        .bind(id, name),
    );
  for (const customer of state.customers) {
    statements.push(
      db
        .prepare(
          "INSERT INTO customers (id, customer_number, name, contact_salutation, contact_first_name, contact_last_name, email, phone, street, postal_code, city, country, markup_percent, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          customer.id,
          customer.number,
          customer.name,
          customer.contactSalutation ?? "Divers",
          customer.contactFirstName ?? "",
          customer.contactLastName ?? "",
          customer.email,
          customer.phone,
          customer.street,
          customer.postalCode,
          customer.city,
          customer.country,
          customer.markup,
          customer.status === "Aktiv" ? "active" : "draft",
        ),
    );
    for (const employee of customer.employees)
      statements.push(
        db
          .prepare(
            "INSERT INTO customer_employees (id, customer_id, name, salutation, first_name, last_name, email, phone, login, password_hash, mail_to_main, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
          )
          .bind(
            employee.id,
            customer.id,
            employee.name,
            employee.salutation ?? "Divers",
            employee.firstName ?? employee.name.split(" ")[0] ?? "",
            employee.lastName ?? employee.name.split(" ").slice(1).join(" "),
            employee.email,
            employee.phone,
            employee.email,
            await passwordFor(
              employee.password,
              existing.results.find(
                (e) => e.id === employee.id && e.customer_id === customer.id,
              ),
            ),
            employee.mailToMain ? 1 : 0,
          ),
      );
  }
  for (const supplier of state.suppliers) {
    statements.push(
      db
        .prepare(
          "INSERT INTO suppliers (id, supplier_number, name, contact_name, email, phone, group_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          supplier.id,
          supplier.number,
          supplier.name,
          supplier.contact,
          supplier.email,
          supplier.phone,
          groupIds.get(supplier.group) ?? null,
        ),
    );
  }
  const suppliersByName = new Map(
    state.suppliers.map((supplier) => [supplier.name, supplier.id]),
  );
  const validSupplierIds = new Set(
    state.suppliers.map((supplier) => supplier.id),
  );
  const validArticleIds = new Set(state.articles.map((article) => article.id));
  const validEmployeeIds = new Set(
    state.customers.flatMap((customer) =>
      customer.employees.map((employee) => employee.id),
    ),
  );
  for (const article of state.articles) {
    const groupName = article.supplier.startsWith("group:")
      ? article.supplier.slice(6)
      : undefined;
    const supplierId = groupName
      ? null
      : (suppliersByName.get(article.supplier) ?? null);
    const articleValues = [
      article.id,
      article.sku,
      ...(hasLegacyArticleName ? [article.name] : []),
      article.designation1 || article.name,
      article.designation2 || "",
      article.customerId &&
      state.customers.some((customer) => customer.id === article.customerId)
        ? article.customerId
        : null,
      supplierId,
      groupName ? (groupIds.get(groupName) ?? null) : null,
      article.stock,
      article.minimum,
      article.unitPrice,
      JSON.stringify(article.stockHistory),
    ];
    statements.push(
      db
        .prepare(
          hasLegacyArticleName
            ? "INSERT INTO articles (id, sku, name, designation_1, designation_2, customer_id, supplier_id, supplier_group_id, stock, reorder_point, unit_price, stock_history_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            : "INSERT INTO articles (id, sku, designation_1, designation_2, customer_id, supplier_id, supplier_group_id, stock, reorder_point, unit_price, stock_history_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(...articleValues),
    );
    article.stockHistory.forEach((event, index) =>
      statements.push(
        db
          .prepare(
            "INSERT INTO stock_events (id, article_id, occurred_at, change, stock_after, reason) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .bind(
            article.id * 1000 + index + 1,
            article.id,
            event.date,
            event.change,
            event.stock,
            event.reason,
          ),
      ),
    );
    for (const template of article.templates)
      statements.push(
        db
          .prepare(
            "INSERT INTO gzd_templates (id, article_id, file_name, object_key, uploaded_at) VALUES (?, ?, ?, ?, ?)",
          )
          .bind(
            template.id,
            article.id,
            template.file,
            template.url ?? `gzd/${article.id}/${template.id}-${template.file}`,
            template.addedAt,
          ),
      );
  }
  appendDocuments(db, statements, state, groupIds);
  for (const user of state.backendUsers)
    statements.push(
      db
        .prepare(
          "INSERT INTO backend_users (id, name, email, role, password_hash, active) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(
          user.id,
          user.name,
          user.email,
          user.role,
          await passwordFor(
            user.password,
            users.results.find((u) => u.id === user.id),
          ),
          user.active ? 1 : 0,
        ),
    );
  const workflow = state.workflowSettings;
  statements.push(
    db
      .prepare(
        "INSERT INTO workflow_settings (id, request_template, offer_template, order_template, confirmation_template, reorder_point_subject, reorder_point_template, request_recipient, offer_recipient, order_recipient, confirmation_recipient, reorder_point_recipient, employee_login_subject, employee_login_template, customer_password_reset_subject, customer_password_reset_template, backend_password_reset_subject, backend_password_reset_template, supplier_offer_subject, offer_email, order_email, attach_request_document, attach_request_gzd, attach_offer_document, attach_offer_gzd, attach_order_document, attach_order_gzd, attach_confirmation_document, attach_confirmation_gzd, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)",
      )
      .bind(
        workflow.requestTemplate,
        workflow.offerTemplate,
        workflow.orderTemplate,
        workflow.confirmationTemplate,
        workflow.reorderPointSubject ||
          "Meldebestand erreicht: {sku} · {article}",
        workflow.reorderPointTemplate ||
          "Guten Tag {customer},\n\nder Meldebestand für den Artikel {sku} · {article} wurde erreicht.\n\nAktueller Bestand: {stock} Stück\nMeldebestand: {minimum} Stück\n\nBitte prüfen Sie eine Nachbestellung.\n\nFreundliche Grüsse\nPrintcenter",
        workflow.requestRecipient || "supplier",
        workflow.offerRecipient || "customer",
        workflow.orderRecipient || "system",
        workflow.confirmationRecipient || "customer",
        workflow.reorderPointRecipient || "customer",
        workflow.employeeLoginSubject ||
          "Ihr Zugang zum Printcenter von {company}",
        workflow.employeeLoginTemplate ||
          "Guten Tag {salutation} {lastName},\n\nIhr persönlicher Zugang zum Kundenportal von {company} ist eingerichtet.\n\nPortal: {portalUrl}\nLogin: {email}\nPasswort: {password}\n\nBitte bewahren Sie diese Zugangsdaten sicher auf.\n\nFreundliche Grüsse\nPrintcenter",
        workflow.customerPasswordResetSubject ||
          "Passwort für Ihr Printcenter-Kundenportal zurücksetzen",
        workflow.customerPasswordResetTemplate ||
          "Guten Tag {salutation} {lastName},\n\nüber den folgenden Link können Sie Ihr Passwort für das Kundenportal von {company} neu setzen:\n\n{resetUrl}\n\nDer Link ist {expiresIn} gültig und kann nur einmal verwendet werden. Falls Sie diese Änderung nicht angefordert haben, können Sie diese E-Mail ignorieren.\n\nFreundliche Grüsse\nPrintcenter",
        workflow.backendPasswordResetSubject ||
          "Passwort für Printcenter zurücksetzen",
        workflow.backendPasswordResetTemplate ||
          "Guten Tag {name},\n\nüber den folgenden Link können Sie Ihr Passwort für das Printcenter-Backend neu setzen:\n\n{resetUrl}\n\nDer Link ist {expiresIn} gültig und kann nur einmal verwendet werden. Falls Sie diese Änderung nicht angefordert haben, können Sie diese E-Mail ignorieren.\n\nFreundliche Grüsse\nPrintcenter",
        workflow.supplierOfferSubject,
        workflow.offerEmail,
        workflow.orderEmail,
        workflow.attachRequestDocument ? 1 : 0,
        workflow.attachRequestGzd ? 1 : 0,
        workflow.attachOfferDocument ? 1 : 0,
        workflow.attachOfferGzd ? 1 : 0,
        workflow.attachOrderDocument ? 1 : 0,
        workflow.attachOrderGzd ? 1 : 0,
        workflow.attachConfirmationDocument ? 1 : 0,
        workflow.attachConfirmationGzd ? 1 : 0,
      ),
  );
  statements.push(
    db.prepare(
      "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('full_state_seeded', '1')",
    ),
  );
  await db.batch(statements);
  await db.prepare("PRAGMA optimize").run();
}

async function databaseHealth(db: D1Database) {
  const expectedTables = [
    "customers",
    "customer_employees",
    "supplier_groups",
    "suppliers",
    "articles",
    "gzd_templates",
    "stock_events",
    "projects",
    "documents",
    "document_lines",
    "document_offer_options",
    "document_attachments",
    "backend_users",
    "workflow_settings",
    "integration_settings",
    "email_sender_profiles",
    "navision_sync_log",
  ];
  const tableRows = await db
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
    .all<{ name: string }>();
  const existing = new Set(tableRows.results.map((row) => row.name));
  const counts: Record<string, number> = {};
  for (const table of expectedTables)
    counts[table] = Number(
      (
        await db
          .prepare(`SELECT COUNT(*) AS count FROM ${table}`)
          .first<{ count: number }>()
      )?.count ?? 0,
    );
  const foreignKeyViolations = await db
    .prepare("PRAGMA foreign_key_check")
    .all<Record<string, string | number>>();
  const brokenDocumentProjects = await db
    .prepare(
      "SELECT COUNT(*) AS count FROM documents d LEFT JOIN projects p ON p.id = d.project_id WHERE d.project_id IS NOT NULL AND p.id IS NULL",
    )
    .first<{ count: number }>();
  const brokenDocumentLines = await db
    .prepare(
      "SELECT COUNT(*) AS count FROM document_lines l LEFT JOIN documents d ON d.id = l.document_id WHERE d.id IS NULL",
    )
    .first<{ count: number }>();
  const brokenOfferOptions = await db
    .prepare(
      "SELECT COUNT(*) AS count FROM document_offer_options o LEFT JOIN documents d ON d.id = o.document_id WHERE d.id IS NULL",
    )
    .first<{ count: number }>();
  return {
    ok:
      expectedTables.every((table) => existing.has(table)) &&
      foreignKeyViolations.results.length === 0 &&
      !brokenDocumentProjects?.count &&
      !brokenDocumentLines?.count &&
      !brokenOfferOptions?.count,
    missingTables: expectedTables.filter((table) => !existing.has(table)),
    foreignKeyViolations: foreignKeyViolations.results,
    brokenLinks: {
      documentProjects: Number(brokenDocumentProjects?.count ?? 0),
      documentLines: Number(brokenDocumentLines?.count ?? 0),
      offerOptions: Number(brokenOfferOptions?.count ?? 0),
    },
    counts,
  };
}

async function readIntegrationSettings(db: D1Database) {
  const row = await db
    .prepare("SELECT * FROM integration_settings WHERE id = 1")
    .first<Record<string, string | number>>();
  return {
    navisionEndpoint: String(row?.navision_endpoint ?? ""),
    navisionTenant: String(row?.navision_tenant ?? ""),
    apiBaseUrl: String(row?.api_base_url ?? ""),
    apiClientId: String(row?.api_client_id ?? ""),
    ftpProtocol: String(row?.ftp_protocol ?? "SFTP"),
    ftpHost: String(row?.ftp_host ?? ""),
    ftpPort: String(row?.ftp_port ?? "22"),
    ftpUsername: String(row?.ftp_username ?? ""),
    ftpDirectory: String(row?.ftp_directory ?? "/printcenter"),
    sftpPullIntervalMinutes: Number(row?.sftp_pull_interval_minutes ?? 60),
    sftpCsvEntity: String(row?.sftp_csv_entity ?? "articles"),
    sftpCsvDelimiter: String(row?.sftp_csv_delimiter ?? ";"),
    sftpCsvHasHeader: Boolean(row?.sftp_csv_has_header ?? 1),
    sftpCsvFilePattern: String(row?.sftp_csv_file_pattern ?? "*.csv"),
    sftpCsvMappings: parseJson<
      Array<{ csvColumn: string; targetField: string }>
    >(String(row?.sftp_csv_mapping_json ?? "[]"), []),
  };
}

async function purgeStoredFiles(bucket: R2Bucket) {
  let cursor: string | undefined;
  let deletedFiles = 0;
  do {
    const page = await bucket.list({ cursor });
    const keys = page.objects.map((object) => object.key);
    if (keys.length) {
      await bucket.delete(keys);
      deletedFiles += keys.length;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deletedFiles;
}

async function purgeBusinessData(db: D1Database) {
  await db.batch([
    db.prepare("DELETE FROM document_attachments"),
    db.prepare("DELETE FROM document_offer_options"),
    db.prepare("DELETE FROM document_lines"),
    db.prepare("DELETE FROM documents"),
    db.prepare("DELETE FROM projects"),
    db.prepare("DELETE FROM gzd_templates"),
    db.prepare("DELETE FROM stock_events"),
    db.prepare("DELETE FROM articles"),
    db.prepare("DELETE FROM customer_accounts"),
    db.prepare("DELETE FROM customer_employees"),
    db.prepare("DELETE FROM suppliers"),
    db.prepare("DELETE FROM supplier_groups"),
    db.prepare("DELETE FROM customers"),
    db.prepare("DELETE FROM navision_sync_log"),
    db.prepare("DELETE FROM app_meta WHERE key LIKE 'portal_preview:%'"),
    db.prepare(
      "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('full_state_seeded', '1')",
    ),
  ]);
  await db.prepare("PRAGMA optimize").run();
}

type Scope = "backend" | "customer" | "supplier" | "preview";
type Actor = {
  scope: Scope;
  id: number;
  customerId?: number;
  admin?: boolean;
  fingerprint: string;
  expires: number;
};
const deny = (status = 403, error = "Zugriff verweigert.") =>
  json({ error }, { status });
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const digest = async (value: string) =>
  hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
const randomKey = () => hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
const validKey = (s: string) => /^[a-f0-9]{64}$/.test(s);
const equal = (a: string, b: string) => {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
async function hashPassword(password: string, salt = randomKey()) {
  if (password.length < 8 || password.length > 256)
    throw new Error("Ungültige Passwortlänge");
  // The Worker caps each WebCrypto PBKDF2 call at 100000 iterations.
  let material = encoder.encode(password);
  for (let i = 0; i < 6; i++) {
    const key = await crypto.subtle.importKey(
      "raw",
      material,
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    material = new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          hash: "SHA-256",
          salt: encoder.encode(salt + ":" + i),
          iterations: 100000,
        },
        key,
        256,
      ),
    );
  }
  return "pc2$" + salt + "$" + hex(material.buffer);
}
const passwordFormat = /^pc2\$[a-f0-9]{64}\$[a-f0-9]{64}$/;
async function verifyPassword(password: string, stored: string) {
  const valid = passwordFormat.test(stored);
  const candidate = await hashPassword(
    password,
    valid ? stored.split("$")[1] : randomKey(),
  );
  return valid && equal(candidate, stored);
}
async function meta(db: D1Database, key: string) {
  return (
    await db
      .prepare("SELECT value FROM app_meta WHERE key=?")
      .bind(key)
      .first<{ value: string }>()
  )?.value;
}
async function putMeta(db: D1Database, key: string, value: unknown) {
  await db
    .prepare("INSERT OR REPLACE INTO app_meta(key,value) VALUES(?,?)")
    .bind(key, JSON.stringify(value))
    .run();
}
async function limit(
  db: D1Database,
  request: Request,
  action: string,
  max: number,
) {
  const ip = request.headers.get("CF-Connecting-IP") || "shared";
  const now = Date.now();
  const key = "limit:" + (await digest(ip + ":" + action));
  const result = await db
    .prepare(
      `INSERT INTO app_meta(key,value) VALUES(?,json_object('until',?,'n',1))
    ON CONFLICT(key) DO UPDATE SET value=CASE WHEN json_extract(value,'$.until')<=? THEN excluded.value
    ELSE json_set(value,'$.n',json_extract(value,'$.n')+1) END RETURNING value`,
    )
    .bind(key, now + 600000, now)
    .first<{ value: string }>();
  return !!result && JSON.parse(result.value).n <= max;
}
type Account = {
  id: number;
  customer_id?: number;
  email: string;
  role?: string;
  password_hash: string;
};
async function account(db: D1Database, scope: Scope, id: number) {
  return db
    .prepare(
      scope === "backend"
        ? "SELECT id,email,role,password_hash FROM backend_users WHERE id=? AND active=1"
        : "SELECT id,customer_id,email,password_hash FROM customer_employees WHERE id=? AND active=1",
    )
    .bind(id)
    .first<Account>();
}
const fingerprint = (row: Account) =>
  digest(
    JSON.stringify([row.id, row.customer_id, row.role, row.password_hash]),
  );
const cookieName = (scope: Scope) => "pc2_" + scope;
function cookieKey(req: Request, scope: Scope) {
  return (
    (req.headers.get("Cookie") || "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookieName(scope) + "="))
      ?.split("=")[1] || ""
  );
}
function sessionResponse(
  req: Request,
  scope: Scope,
  token: string,
  ttl: number,
  body: unknown,
) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return json(body, {
    headers: {
      "Cache-Control": "no-store",
      "Set-Cookie":
        cookieName(scope) +
        "=" +
        token +
        "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
        ttl +
        secure,
    },
  });
}
async function issue(
  db: D1Database,
  req: Request,
  scope: Scope,
  row: Account,
  body: unknown = { ok: true },
) {
  const ttl = scope === "preview" ? 1800 : scope === "supplier" ? 3600 : 43200;
  const token = randomKey();
  const actor: Actor = {
    scope,
    id: row.id,
    customerId: row.customer_id,
    admin: scope === "backend" && row.role === "Admin",
    expires: Date.now() + ttl * 1000,
    fingerprint: await fingerprint(row),
  };
  await db
    .prepare(
      "DELETE FROM app_meta WHERE CASE WHEN (key LIKE 'session:%' OR key LIKE 'reset:%' OR key LIKE 'limit:%' OR key LIKE 'portal_preview:%') AND json_valid(value) THEN COALESCE(json_extract(value,'$.expires'),json_extract(value,'$.expiresAt'),json_extract(value,'$.until'))<? ELSE 0 END",
    )
    .bind(Date.now())
    .run();
  await putMeta(db, "session:" + (await digest(token)), actor);
  return sessionResponse(req, scope, token, ttl, body);
}
async function session(db: D1Database, req: Request, scope: Scope) {
  const key = cookieKey(req, scope);
  if (!validKey(key)) return null;
  const a = parseJson<Actor | null>(
    await meta(db, "session:" + (await digest(key))),
    null,
  );
  if (!a || a.scope !== scope || a.expires <= Date.now()) return null;
  const row =
    scope === "supplier"
      ? await supplierAccount(db, a.id)
      : await account(db, scope, a.id);
  if (!row || (await fingerprint(row)) !== a.fingerprint) return null;
  if (scope === "preview" && !(await session(db, req, "backend"))) return null;
  return a;
}
async function supplierAccount(db: D1Database, id: number) {
  return db
    .prepare(
      "SELECT id,customer_id,supplier_token AS password_hash FROM documents WHERE id=? AND type='Anfrage' AND status='Versendet' AND length(supplier_token)=64",
    )
    .bind(id)
    .first<Account>();
}
async function login(
  db: D1Database,
  req: Request,
  env: Env,
  scope: Scope,
  body: Record<string, unknown>,
) {
  if (!(await limit(db, req, "login", 25)))
    return deny(429, "Bitte später erneut versuchen.");
  const email = String(body.email || "").trim();
  const password = String(body.password || "");
  if (scope === "supplier") {
    const token = String(body.token || "");
    if (!validKey(token)) return deny(401);
    const row = await db
      .prepare(
        "SELECT id,customer_id,supplier_token AS password_hash FROM documents WHERE supplier_token=? AND status='Versendet' AND type='Anfrage'",
      )
      .bind(token)
      .first<Account>();
    return row ? issue(db, req, scope, row) : deny(401);
  }
  if (scope !== "backend" && scope !== "customer") return deny();
  if (password.length < 8 || password.length > 256 || !validEmail(email))
    return deny(401);
  const row =
    scope === "backend"
      ? await db
          .prepare(
            "SELECT id,email,role,password_hash FROM backend_users WHERE active=1 AND email=? COLLATE NOCASE",
          )
          .bind(email)
          .first<Account>()
      : await db
          .prepare(
            "SELECT e.id,e.customer_id,e.email,e.password_hash FROM customer_employees e JOIN customers c ON c.id=e.customer_id WHERE e.active=1 AND e.email=? COLLATE NOCASE AND c.customer_number=? COLLATE NOCASE",
          )
          .bind(email, String(body.customerNumber || "").trim())
          .first<Account>();
  const valid = await verifyPassword(password, row?.password_hash || "");
  if (!row || !valid) return deny(401);
  return issue(db, req, scope, row);
}
async function setup(
  db: D1Database,
  req: Request,
  env: Env,
  body: Record<string, unknown>,
) {
  if (
    !env.PRINTCENTER_OWNER_EMAIL ||
    !req.headers.get("oai-authenticated-user-id") ||
    req.headers.get("oai-authenticated-user-email")?.toLowerCase() !==
      env.PRINTCENTER_OWNER_EMAIL.toLowerCase()
  )
    return deny();
  await invalidateLegacyCredentials(db);
  const password = String(body.password || "");
  if (password.length < 12 || password.length > 256)
    return deny(400, "Bitte mindestens 12 Zeichen wählen.");
  const row = await db
    .prepare(
      "UPDATE backend_users SET password_hash=? WHERE id=1 AND role='Admin' AND active=1 AND password_hash='!reset-required' RETURNING id,email,role,password_hash",
    )
    .bind(await hashPassword(password))
    .first<Account>();
  return row
    ? issue(db, req, "backend", row)
    : deny(409, "Die Einrichtung ist bereits abgeschlossen.");
}

async function invalidateLegacyCredentials(db: D1Database) {
  if (await meta(db, "auth_v2")) return;
  const guard = " WHERE NOT EXISTS(SELECT 1 FROM app_meta WHERE key='auth_v2')";
  await db.batch([
    ...["backend_users", "customer_employees", "customer_accounts"].map(
      (table) =>
        db.prepare(
          "UPDATE " + table + " SET password_hash='!reset-required'" + guard,
        ),
    ),
    db.prepare(
      "UPDATE documents SET supplier_token=NULL,payload=CASE WHEN json_valid(payload) THEN json_remove(payload,'$.supplierToken') ELSE payload END" +
        guard,
    ),
    db.prepare(
      "UPDATE workflow_settings SET employee_login_template=replace(employee_login_template,'{password}','{resetUrl}')" +
        guard,
    ),
    db.prepare(
      "DELETE FROM app_meta" +
        guard +
        " AND (key LIKE '%password_reset:%' OR key LIKE 'portal_preview:%')",
    ),
    db.prepare(
      "INSERT OR IGNORE INTO app_meta(key,value) VALUES('auth_v2','1')",
    ),
  ]);
}

function scopedState(
  state: Awaited<ReturnType<typeof readFullState>>,
  actor: Actor,
) {
  const identity = {
    scope: actor.scope,
    id: actor.id,
    customerId: actor.customerId,
  };
  if (actor.scope === "backend")
    return {
      ...state,
      identity,
      backendUsers: actor.admin
        ? state.backendUsers
        : state.backendUsers.filter((u) => u.id === actor.id),
      workflowSettings: actor.admin ? state.workflowSettings : undefined,
    };
  const supplier = actor.scope === "supplier";
  const customer = state.customers.find((c) => c.id === actor.customerId);
  const groups = new Map<string, string>();
  const articles = supplier
    ? []
    : state.articles
        .filter((a) => a.customerId === actor.customerId)
        .map((a) => {
          if (!groups.has(a.supplier))
            groups.set(a.supplier, "Gruppe " + (groups.size + 1));
          return { ...a, supplier: groups.get(a.supplier)!, unitPrice: 0 };
        });
  const documents = state.documents
    .filter((d) =>
      supplier
        ? d.id === actor.id && d.type === "Anfrage" && d.status === "Versendet"
        : d.employeeId === actor.id &&
          d.customerId === actor.customerId &&
          ["Anfrage", "Angebot", "Auftragsbestätigung"].includes(d.type),
    )
    .map((d) => {
      const line = (item: StateDocumentItem | StateDocument) => {
        const total = d.type === "Anfrage" ? 0 : item.total;
        return {
          articleId: item.articleId,
          article: item.article,
          quantity: item.quantity,
          requestedQuantities: item.requestedQuantities,
          unitPrice: total / (item.quantity || 1),
          subtotal: total,
          total,
          markupAmount: 0,
          printFile: item.printFile,
          printFileUrl: item.printFileUrl,
          supplierGzd: item.supplierGzd,
          supplierGzdUrl: item.supplierGzdUrl,
          gzdStatus: item.gzdStatus,
          offerOptions:
            d.type !== "Angebot"
              ? undefined
              : item.offerOptions?.map((o) => {
                  const price =
                    (o.supplierTotal ?? o.unitPrice * o.quantity) *
                    (1 + d.markupPercent / 100);
                  return {
                    quantity: o.quantity,
                    supplierTotal: price,
                    unitPrice: price / o.quantity,
                  };
                }),
        };
      };
      return {
        ...line(d),
        id: d.id,
        number: d.number,
        type: d.type,
        status: d.status,
        projectId: d.projectId,
        date: d.date,
        createdAt: d.createdAt,
        customerId: supplier ? 0 : d.customerId,
        employeeId: supplier ? undefined : d.employeeId,
        customer: supplier ? "" : d.customer,
        employee: supplier ? "" : d.employee,
        markupPercent: 0,
        deliveryDate: d.deliveryDate,
        supplierDeliveryDate: d.supplierDeliveryDate,
        supplierDeliveryNote: d.supplierDeliveryNote,
        supplierNote: d.supplierNote,
        note: d.note,
        items: d.items?.map((i) => ({ ...line(i), sku: i.sku })),
        supplierToken: supplier ? d.supplierToken : undefined,
      };
    });
  return {
    identity,
    initialized: true,
    customers:
      !customer || supplier
        ? []
        : [
            {
              id: customer.id,
              number: customer.number,
              name: customer.name,
              employees: customer.employees.filter((e) => e.id === actor.id),
              markup: 0,
            },
          ],
    articles,
    documents,
    backendUsers: [],
    suppliers: [],
    groups: [],
  };
}
function canReadFile(state: ReturnType<typeof scopedState>, path: string) {
  const match = (item: { printFileUrl?: string; supplierGzdUrl?: string }) =>
    item.printFileUrl === path || item.supplierGzdUrl === path;
  return (
    state.articles.some((a) => a.templates.some((t) => t.url === path)) ||
    state.documents.some((d) => match(d) || d.items?.some(match))
  );
}
async function uploadedBy(
  env: Env,
  path: string,
  actor: Actor,
  request: Request,
) {
  if (!path.startsWith("/api/files/uploads%2F")) return false;
  const obj = await env.FILES.head(decodeURIComponent(path.slice(11)));
  return (
    obj?.customMetadata?.owner ===
    (await digest(cookieKey(request, actor.scope)))
  );
}
async function consumeReset(
  db: D1Database,
  scope: "customer" | "backend",
  token: string,
  password: string,
) {
  if (password.length < 8 || password.length > 256)
    return deny(400, "Das Passwort muss 8 bis 256 Zeichen enthalten.");
  const key = "reset:" + scope + ":" + (await digest(token));
  const raw = await meta(db, key);
  const reset = parseJson<{
    id: number;
    expiresAt: number;
    signature: string;
  } | null>(raw, null);
  if (!raw || !reset || reset.expiresAt <= Date.now())
    return deny(400, "Dieser Link ist ungültig oder abgelaufen.");
  const row = await account(db, scope, reset.id);
  if (
    !row ||
    reset.signature !== (await digest(row.email + (await fingerprint(row))))
  )
    return deny();
  const table = scope === "backend" ? "backend_users" : "customer_employees";
  const [result] = await db.batch([
    db
      .prepare(
        "UPDATE " +
          table +
          " SET password_hash=? WHERE id=? AND active=1 AND password_hash=? AND email=? AND EXISTS (SELECT 1 FROM app_meta WHERE key=? AND value=?)",
      )
      .bind(
        await hashPassword(password),
        row.id,
        row.password_hash,
        row.email,
        key,
        raw,
      ),
    db.prepare("DELETE FROM app_meta WHERE key=?").bind(key),
  ]);
  return result.meta.changes === 1 ? json({ ok: true }) : deny();
}
async function storeReset(
  db: D1Database,
  scope: "customer" | "backend",
  id: number,
  token: string,
  expiresAt: number,
) {
  const row = await account(db, scope, id);
  if (!row) throw new Error("Zugang inaktiv");
  const key = "reset:" + scope + ":" + (await digest(token));
  await db.batch([
    db
      .prepare(
        "DELETE FROM app_meta WHERE key LIKE ? AND CASE WHEN json_valid(value) THEN json_extract(value,'$.id')=? ELSE 0 END",
      )
      .bind("reset:" + scope + ":%", id),
    db
      .prepare("INSERT INTO app_meta(key,value) VALUES(?,?)")
      .bind(
        key,
        JSON.stringify({
          id,
          expiresAt,
          signature: await digest(row.email + (await fingerprint(row))),
        }),
      ),
  ]);
  return key;
}

async function secureApi(request: Request, env: Env, db: D1Database, url: URL) {
  const path = url.pathname,
    method = request.method;
  const post = method === "POST";
  if (method !== "GET" && !sameOriginRequest(request, url, env)) return deny();
  if (Number(request.headers.get("Content-Length")) > 16 * 1024 * 1024)
    return deny(413);
  const scope = request.headers.get("X-Printcenter") as Scope;
  if (post && path === "/api/setup") {
    return setup(db, request, env, await request.json());
  }
  if (post && path === "/api/login") {
    if (!(await meta(db, "auth_v2"))) return deny(401);
    return login(db, request, env, scope, await request.json());
  }
  const reset = path.match(
    /^\/api\/(customer|backend)-password-resets\/([0-9a-f-]{36})$/,
  );
  if (post && reset) {
    if (!(await limit(db, request, "reset", 20))) return deny(429);
    return consumeReset(
      db,
      reset[1] as "customer" | "backend",
      reset[2],
      String((await request.json<{ password: string }>()).password || ""),
    );
  }
  if (
    method === "GET" &&
    (path.startsWith("/api/files/") || path.startsWith("/api/stock/"))
  ) {
    for (const role of [
      "customer",
      "preview",
      "backend",
      "supplier",
    ] as Scope[]) {
      const user = await session(db, request, role);
      if (!user) continue;
      const visible = scopedState(await readFullState(db), user);
      if (path.startsWith("/api/stock/")) {
        const article = visible.articles.find(
          (a) => a.id === Number(path.split("/").pop()),
        );
        if (article)
          return json({
            articles: [article],
            customers: visible.customers.map((c) => ({
              id: c.id,
              name: c.name,
            })),
          });
        continue;
      }
      if (
        !canReadFile(visible, path) &&
        !(await uploadedBy(env, path, user, request))
      )
        continue;
      const obj = await env.FILES.get(decodeURIComponent(path.slice(11)));
      if (!obj) return deny(404);
      const mime = obj.httpMetadata?.contentType || "";
      const inline =
        /^(application\/pdf|image\/(jpeg|png|gif|webp|avif|bmp))$/.test(mime);
      return new Response(obj.body, {
        headers: {
          "Content-Type": inline ? mime : "application/octet-stream",
          "Content-Disposition": inline ? "inline" : "attachment",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
          "Content-Security-Policy":
            "sandbox; default-src 'none'; frame-ancestors 'self'",
        },
      });
    }
    return deny();
  }
  if (!["backend", "customer", "preview", "supplier"].includes(scope))
    return deny(401);
  if (post && path === "/api/logout") {
    await db
      .prepare("DELETE FROM app_meta WHERE key=?")
      .bind("session:" + (await digest(cookieKey(request, scope))))
      .run();
    return sessionResponse(request, scope, "", 0, { ok: true });
  }
  const actor = await session(db, request, scope);
  if (!actor) return deny(401, "Bitte neu anmelden.");
  if (method === "GET" && path === "/api/state")
    return json(scopedState(await readFullState(db), actor));
  if (post && path === "/api/action" && scope !== "backend") {
    if (!(await limit(db, request, "action:" + actor.scope + actor.id, 80)))
      return deny(429);
    return processAction(actor, db, request, url, env, await request.json());
  }
  if (post && path === "/api/files") {
    if (!(await limit(db, request, "upload:" + actor.scope + actor.id, 60)))
      return deny(429);
    const bindings = env;
    const form = await request.formData();
    const file = form.get("file");
    if (
      !(file instanceof File) ||
      file.size === 0 ||
      file.size > 8_000_000 ||
      file.name.length > 240 ||
      !/\.(pdf|jpg|jpeg|png|gif|webp|avif|bmp|tiff?|heic)$/i.test(file.name)
    )
      return json(
        { error: "Bitte eine gültige Datei auswählen." },
        { status: 400 },
      );
    const safeName =
      file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") ||
      "datei";
    const key = `uploads/${crypto.randomUUID()}-${safeName}`;
    await bindings.FILES.put(key, file.stream(), {
      httpMetadata: {
        contentType: file.type || "application/octet-stream",
        contentDisposition: `attachment; filename="${safeName}"`,
      },
      customMetadata: { owner: await digest(cookieKey(request, scope)) },
    });
    return json({
      name: file.name,
      key,
      url: `/api/files/${encodeURIComponent(key)}`,
    });
  }
  if (scope === "supplier") return deny();
  if (
    post &&
    (path ===
      "/api/" +
        (scope === "backend" ? "backend" : "customer") +
        "-password-resets" ||
      (actor.admin && path.endsWith("/send-login")))
  ) {
    if (!(await limit(db, request, "resetMail:" + actor.id, 8)))
      return deny(429);
    return handleDirectoryApi(request, env, db, url, actor);
  }
  if (scope === "customer" || scope === "preview") {
    if (
      method !== "PUT" ||
      path !== "/api/customers/" + actor.customerId + "/employees/" + actor.id
    )
      return deny();
    const data = await request.json<StateEmployee>();
    if (!validEmail(String(data.email)) || !data.firstName || !data.lastName)
      return deny(400);
    await db.batch([
      db
        .prepare(
          "UPDATE customer_employees SET name=?,first_name=?,last_name=?,salutation=?,phone=?,email=?,login=? WHERE id=? AND customer_id=? AND active=1",
        )
        .bind(
          data.firstName + " " + data.lastName,
          data.firstName,
          data.lastName,
          data.salutation || "Divers",
          data.phone || "",
          data.email,
          data.email,
          actor.id,
          actor.customerId,
        ),
      bumpRevision(db),
    ]);
    return json(
      (await readDirectory(db)).customers
        .find((c) => c.id === actor.customerId)
        ?.employees.find((e) => e.id === actor.id),
    );
  }
  if (path === "/api/profile" && method === "PUT") {
    const { name, email } = await request.json<{
      name: string;
      email: string;
    }>();
    if (!clean(name) || !validEmail(email)) return deny(400);
    await db.batch([
      db
        .prepare(
          "UPDATE backend_users SET name=?,email=? WHERE id=? AND active=1",
        )
        .bind(clean(name), email, actor.id),
      bumpRevision(db),
    ]);
    return json({ ok: true });
  }
  if (!actor.admin && !path.startsWith("/api/portal-previews")) return deny();
  return handleDirectoryApi(request, env, db, url, actor);
}

function appendDocuments(
  db: D1Database,
  statements: D1PreparedStatement[],
  state: Pick<FullState, "customers" | "suppliers" | "articles" | "documents">,
  groupIds: Map<string, number>,
) {
  const suppliersByName = new Map(
    state.suppliers.map((supplier) => [supplier.name, supplier.id]),
  );
  const validSupplierIds = new Set(
    state.suppliers.map((supplier) => supplier.id),
  );
  const validArticleIds = new Set(state.articles.map((article) => article.id));
  const validEmployeeIds = new Set(
    state.customers.flatMap((customer) =>
      customer.employees.map((employee) => employee.id),
    ),
  );
  const projectDocuments = new Map<number, StateDocument[]>();
  for (const document of state.documents) {
    const projectId = document.projectId ?? document.id;
    projectDocuments.set(projectId, [
      ...(projectDocuments.get(projectId) ?? []),
      document,
    ]);
  }
  for (const [projectId, projectDocs] of projectDocuments) {
    const first = projectDocs[0];
    const status = projectDocs.some(
      (item) => item.type === "Auftragsbestätigung",
    )
      ? "confirmed"
      : projectDocs.some((item) => item.type === "Bestellung")
        ? "ordered"
        : projectDocs.some((item) => item.type === "Angebot")
          ? "quoted"
          : "requested";
    const groupName = first.supplier?.startsWith("Lieferantengruppe · ")
      ? first.supplier.slice("Lieferantengruppe · ".length)
      : undefined;
    const candidateSupplierId =
      first.supplierId ??
      (first.supplier ? suppliersByName.get(first.supplier) : undefined);
    statements.push(
      db
        .prepare(
          "INSERT INTO projects (id, title, status, customer_id, customer_employee_id, article_id, supplier_id, supplier_group_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at",
        )
        .bind(
          projectId,
          first.article || first.number,
          status,
          state.customers.some((item) => item.id === first.customerId)
            ? first.customerId
            : null,
          first.employeeId && validEmployeeIds.has(first.employeeId)
            ? first.employeeId
            : null,
          first.articleId && validArticleIds.has(first.articleId)
            ? first.articleId
            : null,
          candidateSupplierId && validSupplierIds.has(candidateSupplierId)
            ? candidateSupplierId
            : null,
          groupName ? (groupIds.get(groupName) ?? null) : null,
          first.date,
          first.date,
        ),
    );
  }
  for (const document of state.documents) {
    const payload = JSON.stringify(document, (key, value) =>
      key === "pdfUrl" ? undefined : value,
    );
    const projectId = document.projectId ?? document.id;
    const candidateSupplierId =
      document.supplierId ??
      (document.supplier ? suppliersByName.get(document.supplier) : undefined);
    statements.push(
      db
        .prepare(
          "INSERT INTO documents (id, document_number, type, status, customer_id, customer_employee_id, supplier_id, subtotal, markup_percent, markup_amount, total, issued_at, project_id, supplier_token, delivery_date, supplier_lead_time, supplier_delivery_date, supplier_delivery_note, supplier_reference, binding_delivery_confirmation_due, requested_quantities_json, note, request_text, document_text, supplier_note, attach_document, attach_gzd, print_file_key, supplier_gzd_key, gzd_status, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          document.id,
          document.number,
          document.type,
          document.status,
          state.customers.some((item) => item.id === document.customerId)
            ? document.customerId
            : null,
          document.employeeId && validEmployeeIds.has(document.employeeId)
            ? document.employeeId
            : null,
          candidateSupplierId && validSupplierIds.has(candidateSupplierId)
            ? candidateSupplierId
            : null,
          document.subtotal,
          document.markupPercent,
          document.markupAmount,
          document.total,
          document.date,
          projectId,
          document.supplierToken ?? null,
          document.deliveryDate ?? null,
          document.supplierLeadTime ?? null,
          document.supplierDeliveryDate ?? null,
          document.supplierDeliveryNote ?? null,
          document.supplierReference ?? null,
          document.bindingDeliveryConfirmationDue ?? null,
          JSON.stringify(document.requestedQuantities ?? []),
          document.note ?? null,
          document.requestText ?? null,
          document.documentText ?? null,
          document.supplierNote ?? null,
          document.attachDocument === false ? 0 : 1,
          document.attachGzd === false ? 0 : 1,
          document.printFile ?? null,
          document.supplierGzd ?? null,
          document.gzdStatus ?? null,
          payload,
        ),
    );
    const documentItems = document.items?.length
      ? document.items
      : [
          {
            articleId: document.articleId ?? 0,
            sku: "",
            article: document.article,
            quantity: document.quantity,
            unitPrice: document.unitPrice,
            total: document.total,
          },
        ];
    for (const item of documentItems)
      statements.push(
        db
          .prepare(
            "INSERT INTO document_lines (document_id, article_id, title, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .bind(
            document.id,
            item.articleId && validArticleIds.has(item.articleId)
              ? item.articleId
              : null,
            item.article,
            item.quantity,
            item.unitPrice,
            item.total,
          ),
      );
    if (!document.items?.length)
      for (const option of document.offerOptions ?? [])
        statements.push(
          db
            .prepare(
              "INSERT INTO document_offer_options (document_id, quantity, supplier_unit_price, supplier_total) VALUES (?, ?, ?, ?)",
            )
            .bind(
              document.id,
              option.quantity,
              option.unitPrice,
              option.supplierTotal ?? option.quantity * option.unitPrice,
            ),
        );
    if (document.printFile)
      statements.push(
        db
          .prepare(
            "INSERT INTO document_attachments (document_id, kind, file_name, object_key) VALUES (?, ?, ?, ?)",
          )
          .bind(
            document.id,
            "customer_gzd",
            document.printFile,
            `documents/${document.id}/customer-${document.printFile}`,
          ),
      );
    if (document.supplierGzd)
      statements.push(
        db
          .prepare(
            "INSERT INTO document_attachments (document_id, kind, file_name, object_key) VALUES (?, ?, ?, ?)",
          )
          .bind(
            document.id,
            "supplier_gzd",
            document.supplierGzd,
            `documents/${document.id}/supplier-${document.supplierGzd}`,
          ),
      );
    for (const item of document.items ?? []) {
      if (item.printFile)
        statements.push(
          db
            .prepare(
              "INSERT INTO document_attachments (document_id, kind, file_name, object_key) VALUES (?, ?, ?, ?)",
            )
            .bind(
              document.id,
              "customer_gzd",
              item.printFile,
              `documents/${document.id}/article-${item.articleId}-customer-${item.printFile}`,
            ),
        );
      if (item.supplierGzd)
        statements.push(
          db
            .prepare(
              "INSERT INTO document_attachments (document_id, kind, file_name, object_key) VALUES (?, ?, ?, ?)",
            )
            .bind(
              document.id,
              "supplier_gzd",
              item.supplierGzd,
              `documents/${document.id}/article-${item.articleId}-supplier-${item.supplierGzd}`,
            ),
        );
    }
  }
}

type InputLine = {
  articleId: number;
  quantities?: number[];
  printFile?: string;
  printFileUrl?: string;
  gzd?: string;
  gzdUrl?: string;
  options?: StateDocument["offerOptions"];
};
type ActionData = InputLine & {
  items?: InputLine[];
  minimum: number;
  documentId: number;
  status: string;
  offerId: number;
  requestId: number;
  deliveryDate: string;
  note: string;
  deliveryNote?: string;
  supplierReference?: string;
  quantity: number;
  itemQuantities?: Record<string, number>;
};
const positive = (q: number) => Number.isSafeInteger(q) && q > 0 && q <= 1e9;
const clean = (v: unknown) =>
  typeof v === "string" ? v.trim().slice(0, 3000) : "";
async function processAction(
  actor: Actor,
  db: D1Database,
  req: Request,
  url: URL,
  env: Env,
  { kind, data }: { kind: string; data: ActionData },
) {
  const supplier = actor.scope === "supplier";
  if (!data || supplier !== (kind === "offer")) return deny();
  const state = await readFullState(db);
  const customer = state.customers.find((c) => c.id === actor.customerId);
  const employee = customer?.employees.find((e) => e.id === actor.id);
  if (!customer || (!supplier && !employee)) return deny();
  if (kind === "minimum") {
    if (!Number.isSafeInteger(data.minimum) || data.minimum < 0)
      return deny(400);
    if (
      !state.articles.some(
        (a) => a.id === data.articleId && a.customerId === actor.customerId,
      )
    )
      return deny();
    const [result] = await db.batch([
      db
        .prepare(
          "UPDATE articles SET reorder_point=? WHERE id=? AND customer_id=?",
        )
        .bind(data.minimum, data.articleId, actor.customerId),
      bumpRevision(db),
    ]);
    return result.meta.changes ? json({ ok: true }) : deny();
  }
  const mine = state.documents.filter(
    (d) => d.customerId === customer.id && d.employeeId === actor.id,
  );
  if (kind === "gzd") {
    const d = mine.find(
      (d) => d.id === data.documentId && d.type === "Angebot",
    );
    if (!d || !["Freigegeben", "In Prüfung", "Abgelehnt"].includes(data.status))
      return deny();
    const row = data.articleId
      ? d.items?.find((i) => i.articleId === data.articleId)
      : d;
    if (!row) return deny();
    row.gzdStatus = data.status as StateDocument["gzdStatus"];
    await db.batch([
      db
        .prepare(
          "UPDATE documents SET gzd_status=?,payload=? WHERE id=? AND customer_employee_id=?",
        )
        .bind(d.gzdStatus ?? null, JSON.stringify(d), d.id, actor.id),
      bumpRevision(db),
    ]);
    return json({ ok: true });
  }
  const workflow = state.workflowSettings;
  if (!workflow) return deny(409, "Bitte zuerst die Vorlagen einrichten.");
  const statements: D1PreparedStatement[] = [];
  const created: StateDocument[] = [];
  const id = state.documents.reduce(
    (next, d) => Math.max(next, d.id + 1),
    Date.now(),
  );
  const date = new Intl.DateTimeFormat("de-CH", { dateStyle: "medium" }).format(
    new Date(),
  );
  const createdAt = new Date().toISOString();
  const next =
    Math.max(
      112,
      ...state.documents.map((d) => Number(d.number.split("-").pop()) || 0),
    ) + 1;
  const number = (prefix: string, offset = 0) =>
    prefix + "-" + new Date().getFullYear() + "-" + (next + offset);
  const claim = (doc: StateDocument) => {
    statements.push(
      db
        .prepare("INSERT INTO app_meta(key,value) VALUES(?,?)")
        .bind("processed:" + doc.id, createdAt),
    );
    statements.push(
      db
        .prepare("UPDATE documents SET status='Bestätigt' WHERE id=?")
        .bind(doc.id),
    );
  };
  const saveFile = async (
    article: StateArticle,
    name?: string,
    path?: string,
    confirmed?: string,
  ) => {
    if (!path) return !name;
    if (
      typeof path !== "string" ||
      !clean(name) ||
      !path.startsWith("/api/files/")
    )
      return false;
    if (
      supplier
        ? path === confirmed
        : article.templates.some((t) => t.url === path)
    )
      return true;
    if (!(await uploadedBy(env, path, actor, req))) return false;
    statements.push(
      db
        .prepare(
          "INSERT INTO gzd_templates (article_id,file_name,object_key,uploaded_at) VALUES(?,?,?,?)",
        )
        .bind(article.id, clean(name), path, createdAt),
    );
    return true;
  };
  const hasDate =
    /^\d{4}-\d{2}-\d{2}$/.test(data.deliveryDate) &&
    Number.isFinite(Date.parse(data.deliveryDate));
  let mail: () => Promise<Response>;
  if (kind === "request") {
    const inputs = data.items ?? [data];
    if (
      !hasDate ||
      !Array.isArray(inputs) ||
      !inputs.length ||
      inputs.length > 30 ||
      new Set(inputs.map((i) => i.articleId)).size !== inputs.length
    )
      return deny(400);
    const items: StateDocumentItem[] = [];
    let target = "";
    for (const input of inputs) {
      const a = state.articles.find(
        (a) => a.id === input.articleId && a.customerId === customer.id,
      );
      const qs = input.quantities;
      if (
        !a ||
        !a.supplier ||
        a.supplier === "Nicht zugeordnet" ||
        (target && a.supplier !== target)
      )
        return deny();
      if (
        !Array.isArray(qs) ||
        !qs.length ||
        qs.length > 5 ||
        !qs.every(positive) ||
        new Set(qs).size !== qs.length
      )
        return deny(400);
      if (!(await saveFile(a, input.printFile, input.printFileUrl)))
        return deny();
      target = a.supplier;
      items.push({
        articleId: a.id,
        sku: a.sku,
        article: a.name,
        requestedQuantities: qs,
        quantity: qs[0],
        unitPrice: 0,
        subtotal: 0,
        markupAmount: 0,
        total: 0,
        printFile: clean(input.printFile) || undefined,
        printFileUrl: input.printFileUrl,
      });
    }
    const first = items[0];
    const doc: StateDocument = {
      ...first,
      id,
      number: number("AF"),
      type: "Anfrage",
      status: "Versendet",
      projectId: id,
      customerId: customer.id,
      customer: customer.name,
      employeeId: actor.id,
      employee: employee!.name,
      supplier: target.replace(/^group:/, "Lieferantengruppe · "),
      supplierId: state.suppliers.find((s) => s.name === target)?.id,
      supplierToken: randomKey(),
      date,
      createdAt,
      deliveryDate: data.deliveryDate,
      note: clean(data.note),
      markupPercent: customer.markup,
      attachDocument: workflow.attachRequestDocument,
      attachGzd: workflow.attachRequestGzd,
      ...(data.items
        ? {
            items,
            article: "Sammelanfrage · " + items.length + " Artikel",
            printFile: undefined,
            printFileUrl: undefined,
          }
        : {}),
    };
    doc.requestText = doc.documentText = renderEmailTemplate(
      workflow.requestTemplate,
      {
        supplier: doc.supplier!,
        customer: doc.customer,
        article: doc.article,
        quantity: doc.quantity,
        quantities: first.requestedQuantities!.join(", "),
        deliveryDate: data.deliveryDate,
        note: doc.note!,
        project: doc.number,
      },
    );
    created.push(doc);
    mail = () =>
      (data.items ? sendCollectiveRequestEmails : sendRequestEmails)(
        {
          ...doc,
          quantities: first.requestedQuantities,
          items: items.map((i) => ({
            ...i,
            quantities: i.requestedQuantities,
          })),
        },
        req,
        url,
        env,
        db,
      );
  } else if (kind === "offer") {
    const parent = state.documents.find(
      (d) =>
        d.id === actor.id &&
        d.id === data.requestId &&
        d.type === "Anfrage" &&
        d.status === "Versendet",
    );
    if (!parent || !hasDate) return deny();
    const lines = parent.items ?? [parent];
    const inputs = parent.items ? data.items : [data];
    if (!Array.isArray(inputs) || inputs.length !== lines.length)
      return deny(400);
    const items: StateDocumentItem[] = [];
    for (const line of lines) {
      const input = parent.items
        ? inputs.find((i) => i.articleId === line.articleId)
        : data;
      const a = state.articles.find(
        (a) => a.id === line.articleId && a.customerId === customer.id,
      );
      const qs = line.requestedQuantities?.length
        ? line.requestedQuantities
        : [line.quantity];
      if (
        !a ||
        !input ||
        !Array.isArray(input.options) ||
        input.options.length !== qs.length
      )
        return deny(400);
      const options = [];
      for (const q of qs) {
        const option = input.options.find((o) => o.quantity === q);
        if (!option) return deny(400);
        const total = option.supplierTotal ?? option.unitPrice * q;
        if (!Number.isFinite(total) || total <= 0 || total > 1e10)
          return deny(400);
        options.push({
          quantity: q,
          unitPrice: total / q,
          supplierTotal: total,
        });
      }
      const path =
        input.gzdUrl ||
        (input.gzd === line.printFile ? line.printFileUrl : undefined);
      if (!(await saveFile(a, input.gzd, path, line.printFileUrl)))
        return deny();
      const subtotal = options[0].supplierTotal,
        markupAmount = (subtotal * customer.markup) / 100;
      items.push({
        articleId: a.id,
        article: line.article,
        sku: a.sku,
        printFile: line.printFile,
        printFileUrl: line.printFileUrl,
        requestedQuantities: qs,
        quantity: qs[0],
        unitPrice: subtotal / qs[0],
        subtotal,
        markupAmount,
        total: subtotal + markupAmount,
        offerOptions: options,
        supplierGzd: clean(input.gzd) || undefined,
        supplierGzdUrl: path,
        gzdStatus: input.gzd ? "In Prüfung" : undefined,
      });
    }
    const subtotal = items.reduce((s, i) => s + i.subtotal, 0),
      markupAmount = (subtotal * customer.markup) / 100;
    const offer: StateDocument = {
      ...parent,
      ...(parent.items ? { items } : items[0]),
      id,
      number: number("AN"),
      type: "Angebot",
      status: "Offen",
      supplierToken: undefined,
      subtotal,
      markupAmount,
      markupPercent: customer.markup,
      total: subtotal + markupAmount,
      date,
      createdAt,
      supplierDeliveryDate: data.deliveryDate,
      supplierDeliveryNote: clean(data.deliveryNote),
      supplierReference: clean(data.supplierReference),
      supplierNote: clean(data.note),
      requestText: undefined,
      documentText: undefined,
      attachDocument: workflow.attachOfferDocument,
      attachGzd: workflow.attachOfferGzd,
    };
    claim(parent);
    created.push(offer);
    const payload = items.map((i) => ({
      articleId: i.articleId,
      options: i.offerOptions,
      gzd: i.supplierGzd,
      gzdUrl: i.supplierGzdUrl,
    }));
    mail = () =>
      (parent.items ? sendCollectiveOfferEmails : sendOfferEmails)(
        {
          ...payload[0],
          items: payload,
          requestId: parent.id,
          supplierToken: parent.supplierToken,
          offerNumber: offer.number,
          deliveryDate: data.deliveryDate,
          deliveryNote: offer.supplierDeliveryNote,
          note: offer.supplierNote,
        },
        req,
        url,
        env,
        db,
      );
  } else {
    const offer = mine.find(
      (d) =>
        d.id === data.offerId && d.type === "Angebot" && d.status === "Offen",
    );
    if (!offer) return deny();
    claim(offer);
    if (kind === "reject") {
      statements.push(
        db
          .prepare(
            "DELETE FROM documents WHERE project_id=? AND customer_employee_id=? AND type IN ('Anfrage','Angebot')",
          )
          .bind(offer.projectId, actor.id),
      );
      statements.push(
        db
          .prepare(
            "DELETE FROM projects WHERE id=? AND NOT EXISTS(SELECT 1 FROM documents WHERE project_id=?)",
          )
          .bind(offer.projectId, offer.projectId),
      );
      statements.push(bumpRevision(db));
      await db.batch(statements);
      return json({ ok: true });
    }
    if (kind !== "accept") return deny();
    const selected = [];
    const itemQuantities: Record<string, number> = {};
    for (const line of offer.items ?? [offer]) {
      const quantity = offer.items
        ? (data.itemQuantities?.[String(line.articleId)] ?? line.quantity)
        : data.quantity;
      const option = line.offerOptions?.find((o) => o.quantity === quantity);
      if (!positive(quantity) || (!option && quantity !== line.quantity))
        return deny(400);
      const subtotal = option
        ? (option.supplierTotal ?? quantity * option.unitPrice)
        : line.subtotal;
      const markupAmount = (subtotal * offer.markupPercent) / 100;
      itemQuantities[String(line.articleId)] = quantity;
      selected.push({
        ...line,
        quantity,
        unitPrice: subtotal / quantity,
        subtotal,
        markupAmount,
        total: subtotal + markupAmount,
        offerOptions: undefined,
        requestedQuantities: undefined,
      });
    }
    const subtotal = selected.reduce((s, i) => s + i.subtotal, 0),
      markupAmount = (subtotal * offer.markupPercent) / 100;
    const base = {
      ...offer,
      quantity: selected[0].quantity,
      unitPrice: selected[0].unitPrice,
      subtotal,
      offerOptions: undefined,
      requestedQuantities: undefined,
      date,
      createdAt,
      documentText: undefined,
      supplierToken: undefined,
    };
    const order: StateDocument = {
      ...base,
      id,
      number: number("BE"),
      type: "Bestellung",
      status: "Versendet",
      markupPercent: 0,
      markupAmount: 0,
      total: subtotal,
      items: offer.items
        ? (selected.map((i) => ({
            ...i,
            markupAmount: 0,
            total: i.subtotal,
          })) as StateDocumentItem[])
        : undefined,
      attachDocument: workflow.attachOrderDocument,
      attachGzd: workflow.attachOrderGzd,
    };
    const confirmation: StateDocument = {
      ...base,
      id: id + 1,
      number: number("AB", 1),
      type: "Auftragsbestätigung",
      status: "Bestätigt",
      markupAmount,
      total: subtotal + markupAmount,
      items: offer.items ? (selected as StateDocumentItem[]) : undefined,
      attachDocument: workflow.attachConfirmationDocument,
      attachGzd: workflow.attachConfirmationGzd,
    };
    created.push(order, confirmation);
    mail = () =>
      sendOrderEmail(
        {
          offerId: offer.id,
          orderNumber: order.number,
          quantity: order.quantity,
          itemQuantities,
        },
        req,
        url,
        env,
        db,
      );
  }
  const groups = await db
    .prepare("SELECT id,name FROM supplier_groups")
    .all<{ id: number; name: string }>();
  appendDocuments(
    db,
    statements,
    { ...state, documents: created },
    new Map(groups.results.map((g) => [g.name, g.id])),
  );
  statements.push(bumpRevision(db));
  await db.batch(statements);
  let sent = false;
  try {
    sent = (await mail()).ok;
  } catch {
    /* Never return SMTP details to portal users. */
  }
  return json({ ok: true, number: created[0].number, sent });
}

async function handleDirectoryApi(
  request: Request,
  env: Env,
  db: D1Database,
  url: URL,
  actor: Actor,
) {
  const customerMatch = url.pathname.match(/^\/api\/customers\/(\d+)$/);
  const employeeMatch = url.pathname.match(
    /^\/api\/customers\/(\d+)\/employees(?:\/(\d+))?$/,
  );
  const employeeLoginMailMatch = url.pathname.match(
    /^\/api\/customers\/(\d+)\/employees\/(\d+)\/send-login$/,
  );
  const supplierMatch = url.pathname.match(/^\/api\/suppliers\/(\d+)$/);
  const emailSenderMatch = url.pathname.match(
    /^\/api\/email-senders\/(\d+)(?:\/(test))?$/,
  );
  const portalPreviewMatch = url.pathname.match(
    /^\/api\/portal-previews\/([0-9a-f-]{36})$/i,
  );
  if (url.pathname === "/api/database/health" && request.method === "GET")
    return json(await databaseHealth(db));
  if (url.pathname === "/api/integrations" && request.method === "GET")
    return json(await readIntegrationSettings(db));
  if (url.pathname === "/api/email-senders" && request.method === "GET")
    return json({
      senders: await readEmailSenders(db),
      productionSecretConfigured: Boolean(env.EMAIL_ENCRYPTION_KEY?.trim()),
    });
  if (url.pathname === "/api/state" && request.method === "PUT") {
    const state = await request.json<FullState>();
    if (state.revision !== ((await meta(db, "portal_revision")) ?? "0"))
      return deny(
        409,
        "Neuere Daten vorhanden. Bitte aktualisieren Sie vor dem Speichern.",
      );
    if (
      !state.backendUsers.some(
        (u) => u.id === actor.id && u.role === "Admin" && u.active,
      )
    )
      return deny();
    await replaceFullState(db, state);
    return json({ ok: true });
  }
  if (request.method === "GET" && url.pathname === "/api/directory")
    return json(await readDirectory(db));
  const body =
    request.method === "GET" ||
    (request.method === "DELETE" && url.pathname !== "/api/system-data") ||
    Boolean(portalPreviewMatch)
      ? {}
      : await request.json<Record<string, unknown>>();

  if (url.pathname === "/api/system-data" && request.method === "DELETE") {
    if (!sameOriginRequest(request, url, env))
      return json(
        { error: "Diese Anfrage ist nicht erlaubt." },
        { status: 403 },
      );
    if (String(body.confirmation || "") !== "ALLE DATEN LÖSCHEN")
      return json(
        { error: "Die Sicherheitsbestätigung ist nicht korrekt." },
        { status: 400 },
      );
    await purgeBusinessData(db);
    let deletedFiles = 0;
    let fileCleanupWarning: string | undefined;
    try {
      deletedFiles = await purgeStoredFiles(env.FILES);
    } catch (error) {
      fileCleanupWarning =
        error instanceof Error
          ? error.message
          : "Gespeicherte Dateien konnten nicht vollständig entfernt werden.";
    }
    return json({ ok: true, deletedFiles, fileCleanupWarning });
  }

  if (url.pathname === "/api/stock-snapshots" && request.method === "POST") {
    if (!sameOriginRequest(request, url, env))
      return json(
        { error: "Diese Anfrage ist nicht erlaubt." },
        { status: 403 },
      );
    const snapshots = Array.isArray(body.snapshots)
      ? body.snapshots.slice(0, 5000)
      : [];
    if (!snapshots.length)
      return json(
        { error: "Es wurden keine Bestandswerte übermittelt." },
        { status: 400 },
      );
    const statements: D1PreparedStatement[] = [];
    const missingSkus: string[] = [];
    const reorderPointAlerts: Array<{
      articleId: number;
      sku: string;
      previousStock: number;
      stock: number;
      minimum: number;
      change: number;
    }> = [];
    let updated = 0;
    let unchanged = 0;
    for (const rawSnapshot of snapshots) {
      const snapshot = rawSnapshot as Record<string, unknown>;
      const sku = String(snapshot.sku || "")
        .trim()
        .slice(0, 120);
      const stock = Number(snapshot.stock);
      if (!sku || !Number.isFinite(stock) || !Number.isInteger(stock)) continue;
      const article = await db
        .prepare(
          "SELECT id, stock, reorder_point FROM articles WHERE sku = ? LIMIT 1",
        )
        .bind(sku)
        .first<{ id: number; stock: number; reorder_point: number }>();
      if (!article) {
        missingSkus.push(sku);
        continue;
      }
      const previousStock = Number(article.stock);
      if (previousStock === stock) {
        unchanged += 1;
        continue;
      }
      const occurredAtValue = String(snapshot.occurredAt || "").trim();
      const occurredAt = Number.isFinite(Date.parse(occurredAtValue))
        ? new Date(occurredAtValue).toISOString()
        : new Date().toISOString();
      const change = stock - previousStock;
      statements.push(
        db
          .prepare("UPDATE articles SET stock = ? WHERE id = ?")
          .bind(stock, article.id),
        db
          .prepare(
            "INSERT INTO stock_events (article_id, occurred_at, change, stock_after, reason) VALUES (?, ?, ?, ?, ?)",
          )
          .bind(
            article.id,
            occurredAt,
            change,
            stock,
            String(snapshot.reason || "Bestandsimport über SFTP").slice(0, 240),
          ),
      );
      if (
        previousStock > article.reorder_point &&
        stock <= article.reorder_point
      ) {
        reorderPointAlerts.push({
          articleId: article.id,
          sku,
          previousStock,
          stock,
          minimum: article.reorder_point,
          change,
        });
        statements.push(
          db
            .prepare(
              "INSERT INTO navision_sync_log (entity_type, entity_id, direction, status, external_reference) VALUES ('reorder_point_alert', ?, 'outbound', 'pending', ?)",
            )
            .bind(article.id, sku),
        );
      }
      updated += 1;
    }
    if (statements.length) await db.batch(statements);
    return json({
      ok: true,
      updated,
      unchanged,
      missingSkus,
      reorderPointAlerts,
      notificationWorkflowReady: true,
    });
  }

  if (
    url.pathname === "/api/customer-password-resets" &&
    request.method === "POST"
  ) {
    if (!sameOriginRequest(request, url, env))
      return json(
        { error: "Diese Anfrage ist nicht erlaubt." },
        { status: 403 },
      );
    const customerId = actor.customerId!,
      employeeId = actor.id;
    if (
      !Number.isInteger(customerId) ||
      customerId <= 0 ||
      !Number.isInteger(employeeId) ||
      employeeId <= 0
    )
      return json(
        { error: "Der Mitarbeiterzugang ist ungültig." },
        { status: 400 },
      );
    const employee = await db
      .prepare(
        "SELECT e.id, e.name, e.salutation, e.first_name, e.last_name, e.email, c.name AS company FROM customer_employees e JOIN customers c ON c.id = e.customer_id WHERE e.id = ? AND e.customer_id = ? AND e.active = 1 LIMIT 1",
      )
      .bind(employeeId, customerId)
      .first<Record<string, string | number | null>>();
    if (!employee)
      return json(
        { error: "Der aktive Mitarbeiterzugang wurde nicht gefunden." },
        { status: 404 },
      );
    const sender = await db
      .prepare(
        "SELECT * FROM email_sender_profiles WHERE active = 1 ORDER BY is_default DESC, id LIMIT 1",
      )
      .first<EmailSenderRow>();
    if (!sender?.password_ciphertext)
      return json(
        {
          error:
            "Bitte zuerst unter E-Mail-Einstellungen einen aktiven SMTP-Absender einrichten.",
        },
        { status: 400 },
      );
    const workflow = await db
      .prepare(
        "SELECT customer_password_reset_subject, customer_password_reset_template FROM workflow_settings ORDER BY id LIMIT 1",
      )
      .first<Record<string, string | null>>();
    const token = crypto.randomUUID();
    const expiresAt = Date.now() + 30 * 60_000;
    const resetUrl = `${publicAppOrigin(env, url)}/passwort-zuruecksetzen/${token}`;
    const salutation =
      employee.salutation && employee.salutation !== "Divers"
        ? String(employee.salutation)
        : "";
    const values = {
      company: String(employee.company),
      salutation,
      firstName: String(employee.first_name ?? ""),
      lastName: String(employee.last_name ?? ""),
      employee: String(employee.name),
      email: String(employee.email),
      resetUrl,
      expiresIn: "30 Minuten",
    };
    const subject = renderEmailTemplate(
      String(
        workflow?.customer_password_reset_subject ??
          "Passwort für Ihr Printcenter-Kundenportal zurücksetzen",
      ),
      values,
    ).replace(/[\r\n]+/g, " ");
    const messageBody = renderEmailTemplate(
      String(
        workflow?.customer_password_reset_template ??
          "Guten Tag {salutation} {lastName},\\n\\nüber den folgenden Link können Sie Ihr Passwort für das Kundenportal von {company} neu setzen:\\n\\n{resetUrl}\\n\\nDer Link ist {expiresIn} gültig und kann nur einmal verwendet werden. Falls Sie diese Änderung nicht angefordert haben, können Sie diese E-Mail ignorieren.\\n\\nFreundliche Grüsse\\nPrintcenter",
      ).replaceAll("\\n", "\n"),
      values,
    );
    const resetKey = await storeReset(
      db,
      "customer",
      employeeId,
      token,
      expiresAt,
    );
    try {
      await sendSmtpMessage(
        sender,
        await decryptEmailPassword(env, db, sender.password_ciphertext),
        String(employee.email),
        subject,
        messageBody,
      );
      return json({ ok: true });
    } catch (error) {
      await db
        .prepare("DELETE FROM app_meta WHERE key = ?")
        .bind(resetKey)
        .run();
      return json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Der Reset-Link konnte nicht versendet werden.",
        },
        { status: 400 },
      );
    }
  }

  if (
    url.pathname === "/api/backend-password-resets" &&
    request.method === "POST"
  ) {
    if (!sameOriginRequest(request, url, env))
      return json(
        { error: "Diese Anfrage ist nicht erlaubt." },
        { status: 403 },
      );
    const userId = actor.id;
    if (!Number.isInteger(userId) || userId <= 0)
      return json(
        { error: "Der Backend-Zugang ist ungültig." },
        { status: 400 },
      );
    const user = await db
      .prepare(
        "SELECT id, name, email FROM backend_users WHERE id = ? AND active = 1 LIMIT 1",
      )
      .bind(userId)
      .first<{ id: number; name: string; email: string }>();
    if (!user)
      return json(
        { error: "Der aktive Backend-Zugang wurde nicht gefunden." },
        { status: 404 },
      );
    const sender = await db
      .prepare(
        "SELECT * FROM email_sender_profiles WHERE active = 1 ORDER BY is_default DESC, id LIMIT 1",
      )
      .first<EmailSenderRow>();
    if (!sender?.password_ciphertext)
      return json(
        {
          error:
            "Bitte zuerst unter E-Mail-Einstellungen einen aktiven SMTP-Absender einrichten.",
        },
        { status: 400 },
      );
    const workflow = await db
      .prepare(
        "SELECT backend_password_reset_subject, backend_password_reset_template FROM workflow_settings ORDER BY id LIMIT 1",
      )
      .first<Record<string, string | null>>();
    const token = crypto.randomUUID();
    const expiresAt = Date.now() + 30 * 60_000;
    const resetUrl = `${publicAppOrigin(env, url)}/backend/passwort-zuruecksetzen/${token}`;
    const values = {
      name: String(user.name),
      email: String(user.email),
      resetUrl,
      expiresIn: "30 Minuten",
    };
    const subject = renderEmailTemplate(
      String(
        workflow?.backend_password_reset_subject ??
          "Passwort für Printcenter zurücksetzen",
      ),
      values,
    ).replace(/[\r\n]+/g, " ");
    const messageBody = renderEmailTemplate(
      String(
        workflow?.backend_password_reset_template ??
          "Guten Tag {name},\\n\\nüber den folgenden Link können Sie Ihr Passwort für das Printcenter-Backend neu setzen:\\n\\n{resetUrl}\\n\\nDer Link ist {expiresIn} gültig und kann nur einmal verwendet werden. Falls Sie diese Änderung nicht angefordert haben, können Sie diese E-Mail ignorieren.\\n\\nFreundliche Grüsse\\nPrintcenter",
      ).replaceAll("\\n", "\n"),
      values,
    );
    const resetKey = await storeReset(db, "backend", userId, token, expiresAt);
    try {
      await sendSmtpMessage(
        sender,
        await decryptEmailPassword(env, db, sender.password_ciphertext),
        String(user.email),
        subject,
        messageBody,
      );
      return json({
        ok: true,
        message: `Der Reset-Link wurde an ${user.email} gesendet.`,
      });
    } catch (error) {
      await db
        .prepare("DELETE FROM app_meta WHERE key = ?")
        .bind(resetKey)
        .run();
      return json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Der Reset-Link konnte nicht versendet werden.",
        },
        { status: 400 },
      );
    }
  }

  if (url.pathname === "/api/portal-previews" && request.method === "POST") {
    if (!sameOriginRequest(request, url, env))
      return json(
        { error: "Diese Anfrage ist nicht erlaubt." },
        { status: 403 },
      );
    const customerId = Number(body.customerId);
    const employeeId = Number(body.employeeId);
    if (
      !Number.isInteger(customerId) ||
      customerId <= 0 ||
      !Number.isInteger(employeeId) ||
      employeeId <= 0
    )
      return json(
        { error: "Der gewählte Mitarbeiterzugang ist ungültig." },
        { status: 400 },
      );
    const employee = await db
      .prepare(
        "SELECT e.id FROM customer_employees e JOIN customers c ON c.id = e.customer_id WHERE e.id = ? AND e.customer_id = ? AND e.active = 1 LIMIT 1",
      )
      .bind(employeeId, customerId)
      .first<{ id: number }>();
    if (!employee)
      return json(
        { error: "Der Mitarbeiterzugang wurde nicht gefunden." },
        { status: 404 },
      );
    const token = crypto.randomUUID();
    const expiresAt = Date.now() + 2 * 60_000;
    await db
      .prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)")
      .bind(
        `portal_preview:${token}`,
        JSON.stringify({ customerId, employeeId, expiresAt }),
      )
      .run();
    return json({ token, expiresAt }, { status: 201 });
  }
  if (
    portalPreviewMatch &&
    (request.method === "POST" || request.method === "DELETE")
  ) {
    const token = portalPreviewMatch[1].toLowerCase();
    const key = `portal_preview:${token}`;
    const stored = await db
      .prepare("DELETE FROM app_meta WHERE key=? RETURNING value")
      .bind(key)
      .first<{ value: string }>();
    if (!stored?.value)
      return json(
        {
          error:
            "Dieser Vorschau-Link ist ungültig oder wurde bereits verwendet.",
        },
        { status: 404 },
      );
    const preview = parseJson<{
      customerId: number;
      employeeId: number;
      expiresAt: number;
    }>(stored.value, { customerId: 0, employeeId: 0, expiresAt: 0 });
    if (preview.expiresAt <= Date.now())
      return json(
        { error: "Dieser Vorschau-Link ist abgelaufen." },
        { status: 410 },
      );
    const row = await account(db, "preview", preview.employeeId);
    if (!row || row.customer_id !== preview.customerId) return deny();
    return issue(db, request, "preview", row, preview);
  }

  if (url.pathname.startsWith("/api/email-senders")) {
    if (!sameOriginRequest(request, url, env))
      return json(
        { error: "Diese Anfrage ist nicht erlaubt." },
        { status: 403 },
      );
    try {
      if (url.pathname === "/api/email-senders" && request.method === "POST") {
        const profile = validateEmailSenderBody(body);
        const password = String(body.password || "");
        if (!password)
          return json(
            { error: "Bitte ein SMTP-Passwort oder App-Passwort eingeben." },
            { status: 400 },
          );
        const count = await db
          .prepare("SELECT COUNT(*) AS count FROM email_sender_profiles")
          .first<{ count: number }>();
        const makeDefault =
          profile.active &&
          (profile.isDefault || Number(count?.count ?? 0) === 0);
        if (makeDefault)
          await db
            .prepare("UPDATE email_sender_profiles SET is_default = 0")
            .run();
        const result = await db
          .prepare(
            "INSERT INTO email_sender_profiles (label, provider, from_name, from_email, reply_to, smtp_host, smtp_port, security, username, password_ciphertext, active, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .bind(
            profile.label,
            profile.provider,
            profile.fromName,
            profile.fromEmail,
            profile.replyTo,
            profile.smtpHost,
            profile.smtpPort,
            profile.security,
            profile.username,
            await encryptEmailPassword(env, db, password),
            profile.active ? 1 : 0,
            makeDefault ? 1 : 0,
          )
          .run();
        const row = await db
          .prepare("SELECT * FROM email_sender_profiles WHERE id = ?")
          .bind(Number(result.meta.last_row_id))
          .first<EmailSenderRow>();
        return json(row ? publicEmailSender(row) : null, { status: 201 });
      }
      if (
        emailSenderMatch &&
        !emailSenderMatch[2] &&
        request.method === "PUT"
      ) {
        const id = Number(emailSenderMatch[1]);
        const existing = await db
          .prepare("SELECT * FROM email_sender_profiles WHERE id = ?")
          .bind(id)
          .first<EmailSenderRow>();
        if (!existing)
          return json(
            { error: "Absenderprofil nicht gefunden." },
            { status: 404 },
          );
        const profile = validateEmailSenderBody(body);
        const password = String(body.password || "");
        if (
          !password &&
          (existing.smtp_host !== profile.smtpHost ||
            existing.smtp_port !== profile.smtpPort ||
            existing.security !== profile.security ||
            existing.username !== profile.username)
        )
          return deny(
            400,
            "Für geänderte Verbindungsdaten bitte das SMTP-Passwort erneut eingeben.",
          );
        if (profile.isDefault)
          await db
            .prepare("UPDATE email_sender_profiles SET is_default = 0")
            .run();
        await db
          .prepare(
            "UPDATE email_sender_profiles SET label = ?, provider = ?, from_name = ?, from_email = ?, reply_to = ?, smtp_host = ?, smtp_port = ?, security = ?, username = ?, password_ciphertext = ?, active = ?, is_default = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          )
          .bind(
            profile.label,
            profile.provider,
            profile.fromName,
            profile.fromEmail,
            profile.replyTo,
            profile.smtpHost,
            profile.smtpPort,
            profile.security,
            profile.username,
            password
              ? await encryptEmailPassword(env, db, password)
              : existing.password_ciphertext,
            profile.active ? 1 : 0,
            profile.isDefault ? 1 : 0,
            id,
          )
          .run();
        const activeDefault = await db
          .prepare(
            "SELECT id FROM email_sender_profiles WHERE active = 1 AND is_default = 1 LIMIT 1",
          )
          .first<{ id: number }>();
        if (!activeDefault)
          await db
            .prepare(
              "UPDATE email_sender_profiles SET is_default = 1 WHERE id = (SELECT id FROM email_sender_profiles WHERE active = 1 ORDER BY id LIMIT 1)",
            )
            .run();
        const row = await db
          .prepare("SELECT * FROM email_sender_profiles WHERE id = ?")
          .bind(id)
          .first<EmailSenderRow>();
        return json(row ? publicEmailSender(row) : null);
      }
      if (
        emailSenderMatch &&
        !emailSenderMatch[2] &&
        request.method === "DELETE"
      ) {
        const id = Number(emailSenderMatch[1]);
        await db
          .prepare("DELETE FROM email_sender_profiles WHERE id = ?")
          .bind(id)
          .run();
        const activeDefault = await db
          .prepare(
            "SELECT id FROM email_sender_profiles WHERE active = 1 AND is_default = 1 LIMIT 1",
          )
          .first<{ id: number }>();
        if (!activeDefault)
          await db
            .prepare(
              "UPDATE email_sender_profiles SET is_default = 1 WHERE id = (SELECT id FROM email_sender_profiles WHERE active = 1 ORDER BY id LIMIT 1)",
            )
            .run();
        return json({ ok: true });
      }
      if (emailSenderMatch?.[2] === "test" && request.method === "POST") {
        const id = Number(emailSenderMatch[1]);
        const profile = await db
          .prepare("SELECT * FROM email_sender_profiles WHERE id = ?")
          .bind(id)
          .first<EmailSenderRow>();
        if (!profile)
          return json(
            { error: "Absenderprofil nicht gefunden." },
            { status: 404 },
          );
        if (!profile.password_ciphertext)
          return json(
            { error: "Für dieses Profil ist kein SMTP-Passwort gespeichert." },
            { status: 400 },
          );
        await sendSmtpTest(
          profile,
          await decryptEmailPassword(env, db, profile.password_ciphertext),
          String(body.recipient || ""),
        );
        await db
          .prepare(
            "UPDATE email_sender_profiles SET last_tested_at = CURRENT_TIMESTAMP, last_test_status = 'success', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          )
          .bind(id)
          .run();
        return json({
          ok: true,
          message: "Die Testmail wurde erfolgreich versendet.",
        });
      }
    } catch (error) {
      if (emailSenderMatch?.[2] === "test")
        await db
          .prepare(
            "UPDATE email_sender_profiles SET last_tested_at = CURRENT_TIMESTAMP, last_test_status = 'error', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          )
          .bind(Number(emailSenderMatch[1]))
          .run();
      return json(
        {
          error:
            error instanceof Error
              ? error.message
              : "E-Mail-Einstellungen konnten nicht verarbeitet werden.",
        },
        { status: 400 },
      );
    }
  }

  if (employeeLoginMailMatch && request.method === "POST") {
    if (!sameOriginRequest(request, url, env))
      return json(
        { error: "Diese Anfrage ist nicht erlaubt." },
        { status: 403 },
      );
    const customerId = Number(employeeLoginMailMatch[1]);
    const employeeId = Number(employeeLoginMailMatch[2]);
    const employee = await db
      .prepare(
        "SELECT e.name, e.salutation, e.first_name, e.last_name, e.email, c.name AS company, c.customer_number FROM customer_employees e JOIN customers c ON c.id = e.customer_id WHERE e.id = ? AND e.customer_id = ? AND e.active = 1",
      )
      .bind(employeeId, customerId)
      .first<Record<string, string | number | null>>();
    if (!employee)
      return json(
        { error: "Der aktive Mitarbeiterzugang wurde nicht gefunden." },
        { status: 404 },
      );
    const sender = await db
      .prepare(
        "SELECT * FROM email_sender_profiles WHERE active = 1 ORDER BY is_default DESC, id LIMIT 1",
      )
      .first<EmailSenderRow>();
    if (!sender?.password_ciphertext)
      return json(
        {
          error:
            "Bitte zuerst unter E-Mail-Einstellungen einen aktiven SMTP-Absender einrichten.",
        },
        { status: 400 },
      );
    const workflow = await db
      .prepare(
        "SELECT employee_login_subject, employee_login_template FROM workflow_settings ORDER BY id LIMIT 1",
      )
      .first<Record<string, string | null>>();
    const salutation =
      employee.salutation && employee.salutation !== "Divers"
        ? String(employee.salutation)
        : "";
    const token = crypto.randomUUID();
    const resetUrl =
      publicAppOrigin(env, url) + "/passwort-zuruecksetzen/" + token;
    await storeReset(db, "customer", employeeId, token, Date.now() + 1800000);
    const values = {
      company: String(employee.company),
      salutation,
      firstName: String(employee.first_name ?? ""),
      lastName: String(employee.last_name ?? ""),
      employee: String(employee.name),
      email: String(employee.email),
      password: "Bitte über den Einrichtungslink setzen.",
      resetUrl,
      portalUrl: `${publicAppOrigin(env, url)}/${encodeURIComponent(String(employee.customer_number))}`,
    };
    const subject = renderEmailTemplate(
      String(
        workflow?.employee_login_subject ??
          "Ihr Zugang zum Printcenter von {company}",
      ),
      values,
    ).replace(/[\r\n]+/g, " ");
    const messageBody = renderEmailTemplate(
      String(
        workflow?.employee_login_template ??
          "Guten Tag {salutation} {lastName},\\n\\nIhr persönlicher Zugang zum Kundenportal von {company} ist eingerichtet.\\n\\nPortal: {portalUrl}\\nLogin: {email}\\nPasswort: {password}\\n\\nBitte bewahren Sie diese Zugangsdaten sicher auf.\\n\\nFreundliche Grüsse\\nPrintcenter",
      ).replaceAll("\\n", "\n"),
      values,
    );
    try {
      await sendSmtpMessage(
        sender,
        await decryptEmailPassword(env, db, sender.password_ciphertext),
        String(employee.email),
        subject,
        messageBody.includes(resetUrl)
          ? messageBody
          : messageBody +
              "\n\nPasswort setzen (30 Minuten gültig): " +
              resetUrl,
      );
      return json({ ok: true });
    } catch (error) {
      return json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Die Zugangsdaten konnten nicht versendet werden.",
        },
        { status: 400 },
      );
    }
  }

  if (url.pathname === "/api/integrations" && request.method === "PUT") {
    const protocol =
      String(body.ftpProtocol || "SFTP") === "FTP" ? "FTP" : "SFTP";
    const allowedIntervals = new Set([0, 15, 30, 60, 180, 360, 720, 1440]);
    const requestedInterval = Number(body.sftpPullIntervalMinutes ?? 60);
    const pullInterval = allowedIntervals.has(requestedInterval)
      ? requestedInterval
      : 60;
    const entity = ["customers", "suppliers", "articles"].includes(
      String(body.sftpCsvEntity),
    )
      ? String(body.sftpCsvEntity)
      : "articles";
    const delimiter = [";", ",", "tab"].includes(String(body.sftpCsvDelimiter))
      ? String(body.sftpCsvDelimiter)
      : ";";
    const mappings = Array.isArray(body.sftpCsvMappings)
      ? body.sftpCsvMappings
          .slice(0, 100)
          .map((mapping) => {
            const item = mapping as Record<string, unknown>;
            return {
              csvColumn: String(item.csvColumn || "")
                .trim()
                .slice(0, 120),
              targetField: String(item.targetField || "")
                .trim()
                .slice(0, 120),
            };
          })
          .filter((mapping) => mapping.csvColumn || mapping.targetField)
      : [];
    await db
      .prepare(
        "INSERT INTO integration_settings (id, navision_endpoint, navision_tenant, api_base_url, api_client_id, ftp_protocol, ftp_host, ftp_port, ftp_username, ftp_directory, sftp_pull_interval_minutes, sftp_csv_entity, sftp_csv_delimiter, sftp_csv_has_header, sftp_csv_file_pattern, sftp_csv_mapping_json, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET navision_endpoint = excluded.navision_endpoint, navision_tenant = excluded.navision_tenant, api_base_url = excluded.api_base_url, api_client_id = excluded.api_client_id, ftp_protocol = excluded.ftp_protocol, ftp_host = excluded.ftp_host, ftp_port = excluded.ftp_port, ftp_username = excluded.ftp_username, ftp_directory = excluded.ftp_directory, sftp_pull_interval_minutes = excluded.sftp_pull_interval_minutes, sftp_csv_entity = excluded.sftp_csv_entity, sftp_csv_delimiter = excluded.sftp_csv_delimiter, sftp_csv_has_header = excluded.sftp_csv_has_header, sftp_csv_file_pattern = excluded.sftp_csv_file_pattern, sftp_csv_mapping_json = excluded.sftp_csv_mapping_json, updated_at = CURRENT_TIMESTAMP",
      )
      .bind(
        body.navisionEndpoint || "",
        body.navisionTenant || "",
        body.apiBaseUrl || "",
        body.apiClientId || "",
        protocol,
        body.ftpHost || "",
        body.ftpPort || (protocol === "SFTP" ? "22" : "21"),
        body.ftpUsername || "",
        body.ftpDirectory || "/printcenter",
        pullInterval,
        entity,
        delimiter,
        body.sftpCsvHasHeader === false ? 0 : 1,
        String(body.sftpCsvFilePattern || "*.csv")
          .trim()
          .slice(0, 160) || "*.csv",
        JSON.stringify(mappings),
      )
      .run();
    return json(await readIntegrationSettings(db));
  }

  if (request.method === "POST" && url.pathname === "/api/customers") {
    const number = await nextNumber(db, "customers");
    const result = await db
      .prepare(
        "INSERT INTO customers (customer_number, name, contact_salutation, contact_first_name, contact_last_name, email, phone, street, postal_code, city, country, markup_percent, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        number,
        body.name,
        body.contactSalutation || "Divers",
        body.contactFirstName || "",
        body.contactLastName || "",
        body.email,
        body.phone,
        body.street,
        body.postalCode,
        body.city,
        body.country || "Schweiz",
        Number(body.markup || 0),
        "draft",
      )
      .run();
    return json(
      {
        ...(await readDirectory(db)).customers.find(
          (customer) => customer.id === Number(result.meta.last_row_id),
        ),
      },
      { status: 201 },
    );
  }
  if (customerMatch && request.method === "PUT") {
    await db
      .prepare(
        "UPDATE customers SET name = ?, contact_salutation = ?, contact_first_name = ?, contact_last_name = ?, email = ?, phone = ?, street = ?, postal_code = ?, city = ?, country = ?, markup_percent = ? WHERE id = ?",
      )
      .bind(
        body.name,
        body.contactSalutation || "Divers",
        body.contactFirstName || "",
        body.contactLastName || "",
        body.email,
        body.phone,
        body.street,
        body.postalCode,
        body.city,
        body.country || "Schweiz",
        Number(body.markup || 0),
        Number(customerMatch[1]),
      )
      .run();
    return json(
      (await readDirectory(db)).customers.find(
        (customer) => customer.id === Number(customerMatch[1]),
      ),
    );
  }
  if (customerMatch && request.method === "DELETE") {
    const id = Number(customerMatch[1]);
    const statements: D1PreparedStatement[] = [];
    if (await tableExists(db, "documents"))
      statements.push(
        db
          .prepare(
            "UPDATE documents SET customer_employee_id = NULL, customer_id = NULL WHERE customer_id = ?",
          )
          .bind(id),
      );
    if (await tableExists(db, "articles"))
      statements.push(
        db
          .prepare(
            "UPDATE articles SET customer_id = NULL WHERE customer_id = ?",
          )
          .bind(id),
      );
    if (await tableExists(db, "customer_accounts"))
      statements.push(
        db
          .prepare("DELETE FROM customer_accounts WHERE customer_id = ?")
          .bind(id),
      );
    statements.push(
      db
        .prepare("DELETE FROM customer_employees WHERE customer_id = ?")
        .bind(id),
      db.prepare("DELETE FROM customers WHERE id = ?").bind(id),
    );
    await db.batch(statements);
    return json({ ok: true });
  }
  if (employeeMatch && request.method === "POST") {
    const customerId = Number(employeeMatch[1]);
    const result = await db
      .prepare(
        "INSERT INTO customer_employees (customer_id, name, salutation, first_name, last_name, email, phone, login, password_hash, mail_to_main) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        customerId,
        body.name,
        body.salutation || "Divers",
        body.firstName || "",
        body.lastName || "",
        body.email,
        body.phone,
        body.email,
        body.password
          ? await hashPassword(String(body.password))
          : "!reset-required",
        body.mailToMain ? 1 : 0,
      )
      .run();
    const directory = await readDirectory(db);
    return json(
      directory.customers
        .find((customer) => customer.id === customerId)
        ?.employees.find(
          (employee) => employee.id === Number(result.meta.last_row_id),
        ),
      { status: 201 },
    );
  }
  if (employeeMatch?.[2] && request.method === "PUT") {
    const employeeId = Number(employeeMatch[2]);
    if (body.password)
      await db
        .prepare(
          "UPDATE customer_employees SET name = ?, salutation = ?, first_name = ?, last_name = ?, email = ?, phone = ?, login = ?, password_hash = ?, mail_to_main = ? WHERE id = ?",
        )
        .bind(
          body.name,
          body.salutation || "Divers",
          body.firstName || "",
          body.lastName || "",
          body.email,
          body.phone,
          body.email,
          await hashPassword(String(body.password)),
          body.mailToMain ? 1 : 0,
          employeeId,
        )
        .run();
    else
      await db
        .prepare(
          "UPDATE customer_employees SET name = ?, salutation = ?, first_name = ?, last_name = ?, email = ?, phone = ?, login = ?, mail_to_main = ? WHERE id = ?",
        )
        .bind(
          body.name,
          body.salutation || "Divers",
          body.firstName || "",
          body.lastName || "",
          body.email,
          body.phone,
          body.email,
          body.mailToMain ? 1 : 0,
          employeeId,
        )
        .run();
    const directory = await readDirectory(db);
    return json(
      directory.customers
        .find((customer) => customer.id === Number(employeeMatch[1]))
        ?.employees.find((employee) => employee.id === employeeId),
    );
  }
  if (employeeMatch?.[2] && request.method === "DELETE") {
    const employeeId = Number(employeeMatch[2]);
    if (await tableExists(db, "documents"))
      await db
        .prepare(
          "UPDATE documents SET customer_employee_id = NULL WHERE customer_employee_id = ?",
        )
        .bind(employeeId)
        .run();
    await db
      .prepare(
        "DELETE FROM customer_employees WHERE id = ? AND customer_id = ?",
      )
      .bind(employeeId, Number(employeeMatch[1]))
      .run();
    return json({ ok: true });
  }

  if (request.method === "POST" && url.pathname === "/api/suppliers") {
    const number = await nextNumber(db, "suppliers");
    const groupId = await resolveGroupId(db, String(body.group || ""));
    const result = await db
      .prepare(
        "INSERT INTO suppliers (supplier_number, name, contact_name, email, phone, group_id) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(number, body.name, body.contact, body.email, body.phone, groupId)
      .run();
    return json(
      (await readDirectory(db)).suppliers.find(
        (supplier) => supplier.id === Number(result.meta.last_row_id),
      ),
      { status: 201 },
    );
  }
  if (supplierMatch && request.method === "PUT") {
    const groupId = await resolveGroupId(db, String(body.group || ""));
    await db
      .prepare(
        "UPDATE suppliers SET name = ?, contact_name = ?, email = ?, phone = ?, group_id = ? WHERE id = ?",
      )
      .bind(
        body.name,
        body.contact,
        body.email,
        body.phone,
        groupId,
        Number(supplierMatch[1]),
      )
      .run();
    return json(
      (await readDirectory(db)).suppliers.find(
        (supplier) => supplier.id === Number(supplierMatch[1]),
      ),
    );
  }
  if (supplierMatch && request.method === "DELETE") {
    const id = Number(supplierMatch[1]);
    const statements: D1PreparedStatement[] = [];
    if (await tableExists(db, "documents"))
      statements.push(
        db
          .prepare(
            "UPDATE documents SET supplier_id = NULL WHERE supplier_id = ?",
          )
          .bind(id),
      );
    if (await tableExists(db, "articles"))
      statements.push(
        db
          .prepare(
            "UPDATE articles SET supplier_id = NULL WHERE supplier_id = ?",
          )
          .bind(id),
      );
    statements.push(db.prepare("DELETE FROM suppliers WHERE id = ?").bind(id));
    await db.batch(statements);
    return json({ ok: true });
  }
  if (request.method === "POST" && url.pathname === "/api/supplier-groups") {
    await db
      .prepare("INSERT OR IGNORE INTO supplier_groups (name) VALUES (?)")
      .bind(body.name)
      .run();
    return json({ name: body.name }, { status: 201 });
  }
  if (
    request.method === "DELETE" &&
    url.pathname.startsWith("/api/supplier-groups/")
  ) {
    const name = decodeURIComponent(
      url.pathname.slice("/api/supplier-groups/".length),
    );
    const group = await db
      .prepare("SELECT id FROM supplier_groups WHERE name = ?")
      .bind(name)
      .first<{ id: number }>();
    if (group) {
      const statements: D1PreparedStatement[] = [
        db
          .prepare("UPDATE suppliers SET group_id = NULL WHERE group_id = ?")
          .bind(group.id),
      ];
      if (await tableExists(db, "articles"))
        statements.push(
          db
            .prepare(
              "UPDATE articles SET supplier_group_id = NULL WHERE supplier_group_id = ?",
            )
            .bind(group.id),
        );
      statements.push(
        db.prepare("DELETE FROM supplier_groups WHERE id = ?").bind(group.id),
      );
      await db.batch(statements);
    }
    return json({ ok: true });
  }
  return json({ error: "Nicht gefunden" }, { status: 404 });
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(
    request: Request,
    env: Env | undefined,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const bindings = env;
    const url = new URL(request.url);

    if (url.pathname === "/_vinext/image") {
      if (!bindings?.IMAGES)
        return new Response("Image service unavailable", { status: 503 });
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(
        request,
        {
          fetchAsset: (path) =>
            bindings.ASSETS.fetch(new Request(new URL(path, request.url))),
          transformImage: async (body, { width, format, quality }) => {
            const result = await bindings.IMAGES.input(body)
              .transform(width > 0 ? { width } : {})
              .output({ format, quality });
            return result.response();
          },
        },
        allowedWidths,
      );
    }

    if (url.pathname.startsWith("/api/")) {
      if (!bindings?.DB)
        return json(
          {
            error:
              "Die Datenbank ist in dieser lokalen Produktionsvorschau nicht verbunden.",
          },
          { status: 503 },
        );
      try {
        return await secureApi(request, bindings, bindings.DB, url);
      } catch {
        return json(
          { error: "Die Änderung konnte nicht gespeichert werden." },
          { status: 500 },
        );
      }
    }

    const result = await handler.fetch(request, bindings as Env, ctx);
    if (!result.headers.get("Content-Type")?.includes("text/html"))
      return result;
    const headers = new Headers(result.headers);
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set(
      "Content-Security-Policy",
      "base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'",
    );
    headers.set("Cache-Control", "no-store");
    return new Response(result.body, { status: result.status, headers });
  },
};

export default worker;
