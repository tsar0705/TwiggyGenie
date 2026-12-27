import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { AgentContextState, ChatMessage, runGenieAgent } from "@/lib/agent";

const ChatRequestSchema = z.object({
  messages: z.array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string(),
    })
  ),
  contextState: z
    .object({
      pendingConfirmationId: z.string().optional(),
      pendingTotalAmount: z.number().optional(),
      pendingRequiresHighValue: z.boolean().optional(),
      awaitingHighValueReconfirm: z.boolean().optional(),
      lastOrderId: z.string().optional(),
      lastRestaurantId: z.string().optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  const user = authenticateRequest(req);
  if (!user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: z.infer<typeof ChatRequestSchema>;
  try {
    const raw = await req.json();
    const parsed = ChatRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: "Invalid chat payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    body = parsed.data;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      try {
        await runGenieAgent(
          user,
          body.messages as ChatMessage[],
          (body.contextState ?? {}) as AgentContextState,
          (event) => send(event)
        );
      } catch (err) {
        send({
          type: "error",
          error: err instanceof Error ? err.message : "Agent execution failed",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
