import { Trash2 } from "lucide-react";

import { createCategoryAction, deleteCategoryAction, renameCategoryAction } from "@/app/actions";
import { IconToken } from "@/components/icon-token";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import type { CategoryRecord } from "@/lib/types";

export function CategoryManager({
  categories,
  disabled = false
}: {
  categories: CategoryRecord[];
  disabled?: boolean;
}) {
  return (
    <div className="space-y-4">
      {categories.map((category) => (
        <Panel className="flex flex-col gap-4 p-5" key={category.id}>
          <div className="flex items-center gap-3">
            <IconToken color={category.color} name={category.icon} />
            <div>
              <p className="font-medium text-on-background">{category.name}</p>
              <p className="text-sm text-on-surface-variant">{category.slug}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <form action={renameCategoryAction.bind(null, category.id)} className="flex flex-1 gap-3">
              <fieldset className="flex flex-1 gap-3" disabled={disabled}>
                <input
                  className="h-12 flex-1 rounded-2xl border-none bg-surface-container-lowest px-4 text-sm text-on-surface focus:ring-2 focus:ring-primary/20"
                  defaultValue={category.name}
                  name="name"
                  required
                  type="text"
                />
                <SubmitButton pendingLabel="Saving..." variant="secondary">
                  Save
                </SubmitButton>
              </fieldset>
            </form>

            <form action={deleteCategoryAction.bind(null, category.id)}>
              <fieldset disabled={disabled}>
                <Button type="submit" variant="ghost">
                  <Trash2 className="h-4 w-4" />
                  Delete
                </Button>
              </fieldset>
            </form>
          </div>
        </Panel>
      ))}

      <Panel className="p-5">
        <form action={createCategoryAction} className="flex flex-col gap-4 md:flex-row">
          <fieldset className="contents" disabled={disabled}>
            <input
              className="h-12 flex-1 rounded-2xl border-none bg-surface-container-lowest px-4 text-sm text-on-surface focus:ring-2 focus:ring-primary/20"
              name="name"
              placeholder="Add category"
              required
              type="text"
            />
            <SubmitButton pendingLabel="Creating..." variant="primary">
              Create category
            </SubmitButton>
          </fieldset>
        </form>
      </Panel>
    </div>
  );
}
