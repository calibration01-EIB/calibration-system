Deno.serve((req: Request) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }
  return new Response(
    JSON.stringify({ error: "This endpoint has been retired." }),
    { status: 410, headers },
  );
});
