import os from 'os';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const certsDir = path.resolve(rootDir, 'certs');

function findOpenSSL() {
  try {
    execSync('openssl version', { stdio: 'ignore' });
    return 'openssl';
  } catch {
    const candidates = [
      'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
      'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe',
      'C:\\Program Files (x86)\\Git\\bin\\openssl.exe',
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return `"${c}"`;
    }
  }
  return null;
}

export function generateCertificates() {
  if (!fs.existsSync(certsDir)) {
    fs.mkdirSync(certsDir, { recursive: true });
  }

  const openssl = findOpenSSL();
  if (!openssl) {
    console.error('[Certs] OpenSSL not found. Please install Git or OpenSSL.');
    return false;
  }

  // Gather IPs
  const interfaces = os.networkInterfaces();
  const ips = ['127.0.0.1'];
  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] || []) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  const uniqueIps = Array.from(new Set(ips));

  console.log('[Certs] Generating certificates for IPs:', uniqueIps.join(', '));

  const caKey = path.join(certsDir, 'ca.key');
  const caCrt = path.join(certsDir, 'ca.crt');
  const serverKey = path.join(certsDir, 'key.pem');
  const serverCsr = path.join(certsDir, 'server.csr');
  const serverCrt = path.join(certsDir, 'cert.pem');
  const sanCnf = path.join(certsDir, 'san.cnf');

  // 1. Generate Root CA if not exists
  if (!fs.existsSync(caKey) || !fs.existsSync(caCrt)) {
    console.log('[Certs] Creating Root CA...');
    execSync(`${openssl} genrsa -out "${caKey}" 2048`, { stdio: 'ignore' });
    execSync(
      `${openssl} req -x509 -new -nodes -key "${caKey}" -sha256 -days 3650 -out "${caCrt}" -subj "/CN=BeamDrop Local CA/O=BeamDrop/C=US"`,
      { stdio: 'ignore' }
    );
  }

  // 2. Generate Server Key if not exists
  if (!fs.existsSync(serverKey)) {
    execSync(`${openssl} genrsa -out "${serverKey}" 2048`, { stdio: 'ignore' });
  }

  // 3. Create SAN config
  let cnfContent = `[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
req_extensions = req_ext

[dn]
C = US
O = BeamDrop
CN = BeamDrop Local Server

[req_ext]
subjectAltName = @alt_names

[alt_names]
DNS.1 = localhost
DNS.2 = *.localhost
DNS.3 = beamdrop.local
`;

  uniqueIps.forEach((ip, idx) => {
    cnfContent += `IP.${idx + 1} = ${ip}\n`;
  });

  fs.writeFileSync(sanCnf, cnfContent);

  // 4. Generate CSR & Sign with CA
  execSync(`${openssl} req -new -key "${serverKey}" -out "${serverCsr}" -config "${sanCnf}"`, { stdio: 'ignore' });
  execSync(
    `${openssl} x509 -req -in "${serverCsr}" -CA "${caCrt}" -CAkey "${caKey}" -CAcreateserial -out "${serverCrt}" -days 825 -sha256 -extfile "${sanCnf}" -extensions req_ext`,
    { stdio: 'ignore' }
  );

  console.log('[Certs] Certificates successfully generated in certs/');
  console.log('  CA Root Cert:   certs/ca.crt (Install on Android for full trust)');
  console.log('  Server Cert:    certs/cert.pem');
  console.log('  Server Key:     certs/key.pem');
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  generateCertificates();
}
