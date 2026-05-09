// Composes all tool factories into a single tool map for streamText.
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import { buildBrowserTools } from "../../_shared/browserTools.ts";
import type { ToolCtx } from "../shared.ts";

import { makeCoreTools } from "./core.ts";
import { makeEditTools } from "./edit.ts";
import { makeSearchTools } from "./search.ts";
import { makeWebTools } from "./web.ts";
import { makeMultiEditTools } from "./multi-edit.ts";
import { makeBuildTools } from "./build.ts";
import { makeOpsTools } from "./ops.ts";
import { makeSupabaseDdlTools } from "./supabase-ddl.ts";
import { makeSupabaseAuthTools } from "./supabase-auth.ts";
import { makeMemoryTools } from "./memory.ts";
import { makePlanTools } from "./plan.ts";
import { makeHealTools } from "./heal.ts";
import { makeGithubTools } from "./github.ts";
import { makeScaffoldAuthTools } from "./scaffold-auth.ts";
import { makeScaffoldEdgeTools } from "./scaffold-edge.ts";
import { makeSmokeTools } from "./smoke.ts";

export function buildTools(sandbox: DaytonaSandbox, ctx: ToolCtx, cwd = "/root/app") {
  return {
    ...makeCoreTools(sandbox, ctx, cwd),
    ...makeEditTools(sandbox, ctx, cwd),
    ...makeSearchTools(sandbox, ctx, cwd),
    ...makeWebTools(sandbox, ctx, cwd),
    ...makeMultiEditTools(sandbox, ctx, cwd),
    ...makeBuildTools(sandbox, ctx, cwd),
    ...makeOpsTools(sandbox, ctx, cwd),
    ...makeSupabaseDdlTools(sandbox, ctx, cwd),
    ...makeSupabaseAuthTools(sandbox, ctx, cwd),
    ...makeMemoryTools(sandbox, ctx, cwd),
    ...makePlanTools(sandbox, ctx, cwd),
    ...makeHealTools(sandbox, ctx, cwd),
    ...makeGithubTools(sandbox, ctx, cwd),
    ...makeScaffoldAuthTools(sandbox, ctx, cwd),
    ...makeScaffoldEdgeTools(sandbox, ctx, cwd),
    ...makeSmokeTools(sandbox, ctx, cwd),
    ...buildBrowserTools(sandbox, cwd, ctx.projectId),
  };
}
