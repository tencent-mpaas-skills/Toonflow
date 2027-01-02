import { Router } from "express";
import { requireAdmin } from "@toonflow/multi-tenant-scaffold/host/control";
import { getLocalVendors, listSchema } from "@toonflow/multi-tenant-scaffold/host/utils/media/builtin";
import { validateFields } from "@toonflow/multi-tenant-scaffold/host/lib/middleware";
import { success } from "@toonflow/multi-tenant-scaffold/host/lib/responseFormat";

const inputSchema = listSchema;

export default Router().get("/", validateFields(inputSchema.shape, "query"), async (req, res) => {
  requireAdmin(req);
  const { kind } = inputSchema.parse(req.query);
  res.set("Cache-Control", "no-store").json(success(getLocalVendors(kind)));
});
