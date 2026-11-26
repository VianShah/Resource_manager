import { buildExportUrl } from '../api/client.js';

/**
 * Triggers a browser download of the currently filtered AWS inventory & cost summary
 * in CSV or JSON format directly from the backend export endpoint.
 */
export async function downloadExport({ format, regions, services, product, search, status }) {
  const url = buildExportUrl({ format, regions, services, product, search, status });
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Export failed (${response.status})`);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateSlug = new Date().toISOString().slice(0, 10);
  link.href = objectUrl;
  link.download = `cloudpulse-product-report-${dateSlug}.${format}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}
