// Doc snippet, verbatim (2026-12-09): a bare React `useFrontendTool` call on the Angular page, no file name, no component.
useFrontendTool({
  name: "deleteOrder",
  description: "Delete one of the signed-in user's orders",
  parameters: z.object({ orderId: z.string() }),
  handler: async ({ orderId }) => deleteOrder(orderId),
  webmcp: false,
});
