/** The paper's abstract page on arXiv. */
export function absUrl(id) {
  return `https://arxiv.org/abs/${encodeURIComponent(id)}`;
}

/** The paper's PDF on arXiv. Unlike the abstract page, arXiv allows it to be embedded. */
export function pdfUrl(id) {
  return `https://arxiv.org/pdf/${encodeURIComponent(id)}`;
}

/** The PDF for the in-app reader: page-width zoom, thumbnail panel closed (PDF open parameters). */
export function readerPdfUrl(id) {
  return `${pdfUrl(id)}#navpanes=0&view=FitH`;
}
