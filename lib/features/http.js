// The few lines every feature route starts with.

// False after answering 405 to a method the route does not take.
export function allowMethods(req, res, methods) {
  if (methods.includes(req.method)) return true;
  res.setHeader('Allow', methods.join(', '));
  res.status(405).json({ error: 'Method not allowed' });
  return false;
}

// A query or body field as a trimmed string; '' for anything else. A repeated
// parameter arrives as an array, and must not be joined into something nobody
// sent.
export const text = (value) => (typeof value === 'string' ? value.trim() : '');

// Runs a route's work, turning a thrown error into a logged 502.
export async function attempt(res, message, work) {
  try {
    return await work();
  } catch (err) {
    console.error(`${message}:`, err);
    if (!res.headersSent) res.status(502).json({ error: message });
    return undefined;
  }
}
