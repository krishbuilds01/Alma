import type { Instrumentation } from "next";

/** Central fallback for exceptions that escape an App Router Route Handler. */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context
) => {
  if (context.routeType !== "route") return;
  if (process.env.NEXT_RUNTIME === "edge") return;

  const { getSafeRequestId, getVerifiedApiActor, logApiException } = await import("@/lib/api-error-logging");

  await logApiException(error, {
    route: request.path,
    method: request.method,
    requestId: getSafeRequestId(request.headers),
    routeType: context.routeType,
    statusCode: 500,
    actor: await getVerifiedApiActor(request.headers, request.path),
  });
};
