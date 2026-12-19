import Link from "next/link";

import { FormPage } from "@aether-os/harmonia";
import { templatePath, workPath, type WorkScope } from "@/lib/work";

import { NewWorkItemForm } from "./work-forms";

/** New work's form. */
export function NewWork({ scope }: { scope: WorkScope }) {
  return (
    <FormPage
      title="New work"
      back={{ href: workPath(scope), label: "Work" }}
      description={
        <>
          Or make it{" "}
          <Link href={templatePath(scope)} className="underline">
            from a template
          </Link>
          , with its parts and who is responsible.
        </>
      }
    >
      <NewWorkItemForm scope={scope} />
    </FormPage>
  );
}
