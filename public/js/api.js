export async function fetchPapers() {
  const res = await fetch("/api/papers");
  if (!res.ok) throw new Error(`The server returned ${res.status}`);
  return res.json();
}

export async function updateStatus(id, status) {
  const res = await fetch(`/api/papers/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`The server returned ${res.status}`);
  return res.json();
}
