// Certificados HTTPS locais: necessários para o celular instalar o Deck Board como app (PWA).
//
// Cria uma autoridade certificadora (CA) própria, guardada em data/, que o celular instala uma vez.
// A CA tem "name constraints": ela só consegue validar endereços de rede local (192.168.x.x, 10.x.x.x,
// 172.16-31.x.x, 127.x, localhost e *.local). Mesmo que alguém copiasse a chave dela, não daria para
// usá-la para se passar por sites da internet.
//
// O certificado do servidor é refeito sozinho quando o IP do notebook muda ou está perto de vencer;
// a CA continua a mesma, então o celular não precisa instalar nada de novo.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import forge from 'node-forge';

const { pki, asn1 } = forge;

const PRIVATE_RANGES = [
  { base: [10, 0, 0, 0], mask: [255, 0, 0, 0] },
  { base: [172, 16, 0, 0], mask: [255, 240, 0, 0] },
  { base: [192, 168, 0, 0], mask: [255, 255, 0, 0] },
  { base: [127, 0, 0, 0], mask: [255, 0, 0, 0] },
];
const PERMITTED_DNS = ['localhost', 'local'];

/** O IP está numa faixa que a CA pode validar? */
export function isPrivateIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !(n >= 0 && n <= 255))) return false;
  return PRIVATE_RANGES.some(({ base, mask }) => parts.every((p, i) => (p & mask[i]) === base[i]));
}

function newKeyPair() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const key = pki.privateKeyFromPem(pem);
  return { key, publicKey: pki.setRsaPublicKey(key.n, key.e), pem };
}

const serial = () => '01' + crypto.randomBytes(15).toString('hex'); // positivo, 16 bytes

/** Extensão X.509 NameConstraints (2.5.29.30) só com subárvores permitidas. */
function nameConstraintsExtension() {
  const ctx = asn1.Class.CONTEXT_SPECIFIC;
  const uni = asn1.Class.UNIVERSAL;
  const subtree = (generalName) => asn1.create(uni, asn1.Type.SEQUENCE, true, [generalName]);
  const subtrees = [
    ...PRIVATE_RANGES.map(({ base, mask }) =>
      subtree(asn1.create(ctx, 7, false, String.fromCharCode(...base, ...mask)))),
    ...PERMITTED_DNS.map((name) => subtree(asn1.create(ctx, 2, false, name))),
  ];
  const value = asn1.create(uni, asn1.Type.SEQUENCE, true, [asn1.create(ctx, 0, true, subtrees)]);
  return { id: '2.5.29.30', critical: true, value: asn1.toDer(value).getBytes() };
}

function createCA() {
  const { key, publicKey, pem } = newKeyPair();
  const cert = pki.createCertificate();
  cert.publicKey = publicKey;
  cert.serialNumber = serial();
  cert.validity.notBefore = new Date(Date.now() - 24 * 3600e3);
  cert.validity.notAfter = new Date(Date.now() + 10 * 365 * 24 * 3600e3);
  const attrs = [
    { name: 'commonName', value: 'Deck Board - rede local' },
    { name: 'organizationName', value: 'Deck Board' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true, pathLenConstraint: 0, critical: true },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
    { name: 'subjectKeyIdentifier' },
    nameConstraintsExtension(),
  ]);
  cert.sign(key, forge.md.sha256.create());
  return { keyPem: pem, certPem: pki.certificateToPem(cert) };
}

function createServerCert(ca, ips, dnsNames) {
  const caKey = pki.privateKeyFromPem(ca.keyPem);
  const caCert = pki.certificateFromPem(ca.certPem);
  const { publicKey, pem } = newKeyPair();
  const cert = pki.createCertificate();
  cert.publicKey = publicKey;
  cert.serialNumber = serial();
  cert.validity.notBefore = new Date(Date.now() - 24 * 3600e3);
  cert.validity.notAfter = new Date(Date.now() + 397 * 24 * 3600e3); // limite aceito por iOS e Chrome
  cert.setSubject([{ name: 'organizationName', value: 'Deck Board' }]);
  cert.setIssuer(caCert.subject.attributes);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false, critical: true },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
    { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectKeyIdentifier' },
    { name: 'authorityKeyIdentifier', keyIdentifier: caCert.generateSubjectKeyIdentifier().getBytes() },
    {
      name: 'subjectAltName',
      altNames: [...dnsNames.map((value) => ({ type: 2, value })), ...ips.map((ip) => ({ type: 7, ip }))],
    },
  ]);
  cert.sign(caKey, forge.md.sha256.create());
  return { keyPem: pem, certPem: pki.certificateToPem(cert) };
}

export class LocalCerts {
  constructor(dataDir) {
    this.files = {
      caKey: path.join(dataDir, 'ca-key.pem'),
      caCert: path.join(dataDir, 'ca-cert.pem'),
      key: path.join(dataDir, 'server-key.pem'),
      cert: path.join(dataDir, 'server-cert.pem'),
      meta: path.join(dataDir, 'server-cert.json'),
    };
    this.ca = this.#loadOrCreateCA();
  }

  #loadOrCreateCA() {
    const f = this.files;
    if (fs.existsSync(f.caKey) && fs.existsSync(f.caCert)) {
      return { keyPem: fs.readFileSync(f.caKey, 'utf8'), certPem: fs.readFileSync(f.caCert, 'utf8') };
    }
    const ca = createCA();
    fs.writeFileSync(f.caKey, ca.keyPem, { mode: 0o600 });
    fs.writeFileSync(f.caCert, ca.certPem);
    for (const p of [f.key, f.cert, f.meta]) fs.rmSync(p, { force: true }); // assinados pela CA antiga
    return ca;
  }

  /** Certificado da CA em DER, para o celular baixar e instalar. */
  caDer() {
    return Buffer.from(asn1.toDer(pki.certificateToAsn1(pki.certificateFromPem(this.ca.certPem))).getBytes(), 'binary');
  }

  /** Impressão digital SHA-256 da CA (para conferir no celular). */
  caFingerprint() {
    return crypto.createHash('sha256').update(this.caDer()).digest('hex').toUpperCase().match(/../g).join(':');
  }

  /**
   * Devolve { key, cert } do servidor, cobrindo todos os IPs da rede local informados.
   * Gera um novo se algum IP não estiver coberto ou se faltar menos de 30 dias para vencer.
   */
  serverCert(lanIps, hostname) {
    const ips = [...new Set(['127.0.0.1', ...lanIps.filter(isPrivateIPv4)])].sort();
    const host = String(hostname || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
    const dns = ['localhost', ...(host ? [`${host}.local`] : [])];
    const f = this.files;

    try {
      const meta = JSON.parse(fs.readFileSync(f.meta, 'utf8'));
      const covered = ips.every((ip) => meta.ips.includes(ip)) && dns.every((d) => meta.dns.includes(d));
      const fresh = new Date(meta.notAfter).getTime() - Date.now() > 30 * 24 * 3600e3;
      if (covered && fresh) {
        return { key: fs.readFileSync(f.key, 'utf8'), cert: fs.readFileSync(f.cert, 'utf8'), changed: false };
      }
      // mantém IPs antigos também, para não invalidar o app se a rede alternar
      for (const ip of meta.ips || []) if (!ips.includes(ip)) ips.push(ip);
    } catch {}

    const { keyPem, certPem } = createServerCert(this.ca, ips.slice(0, 30), dns);
    fs.writeFileSync(f.key, keyPem, { mode: 0o600 });
    fs.writeFileSync(f.cert, certPem);
    const notAfter = pki.certificateFromPem(certPem).validity.notAfter.toISOString();
    fs.writeFileSync(f.meta, JSON.stringify({ ips, dns, notAfter }, null, 2));
    return { key: keyPem, cert: certPem, changed: true };
  }
}
