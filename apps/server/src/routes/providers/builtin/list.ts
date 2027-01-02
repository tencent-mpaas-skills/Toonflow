import { Router } from "express";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const inputSchema = u.builtinProvider.listSchema;

export default Router().get("/", validateFields(inputSchema.shape, "query"), async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  const { kind } = inputSchema.parse(req.query);
  res.set("Cache-Control", "no-store").json(success(u.builtinProvider.getLocalVendors(kind)));
});
