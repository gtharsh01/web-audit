import net from 'node:net';
import tls from 'node:tls';

/**
 * Open a TLS connection and report certificate / protocol details.
 * Certificate errors are reported, not thrown, so they can be audited.
 */
export function getTlsInfo(hostname, port = 443, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const host = hostname.replace(/^\[|\]$/g, '');
    const socket = tls.connect(
      {
        host,
        port,
        servername: net.isIP(host) ? undefined : host,
        rejectUnauthorized: false,
        timeout,
      },
      () => {
        const cert = socket.getPeerCertificate();
        const validTo = cert?.valid_to ? new Date(cert.valid_to) : null;
        const info = {
          protocol: socket.getProtocol(),
          authorized: socket.authorized,
          authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
          subject: cert?.subject?.CN || null,
          issuer: cert?.issuer?.O || cert?.issuer?.CN || null,
          validFrom: cert?.valid_from || null,
          validTo: cert?.valid_to || null,
          daysRemaining: validTo ? Math.floor((validTo.getTime() - Date.now()) / 86_400_000) : null,
        };
        socket.end();
        resolve(info);
      },
    );
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('TLS handshake timed out'));
    });
    socket.on('error', reject);
  });
}
