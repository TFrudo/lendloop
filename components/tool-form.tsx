"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Category, Condition } from "@/convex/lib/validators";
import { CATEGORY_LABELS, CONDITION_LABELS, errorMessage } from "@/lib/format";

export type ToolValues = { name: string; category: Category; condition: Condition; description: string };

const EMPTY: ToolValues = { name: "", category: "power_tools", condition: "good", description: "" };
const categoryItems = Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }));
const conditionItems = Object.entries(CONDITION_LABELS).map(([value, label]) => ({ value, label }));

/** Add (toolId undefined) or edit a listing. Length limits match convex/lib/tools.ts; the server checks again. */
export function ToolFormDialog({
  open,
  onOpenChange,
  toolId,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  toolId?: Id<"tools">;
  initial?: ToolValues;
}) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [values, setValues] = useState<ToolValues>(initial ?? EMPTY);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (toolId) {
        await update({ toolId, ...values });
        toast.success("Listing updated");
      } else {
        await create(values);
        toast.success("Listing added");
        setValues(EMPTY);
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{toolId ? "Edit listing" : "List a tool"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="tool-name">Name</Label>
            <Input
              id="tool-name"
              value={values.name}
              onChange={(e) => setValues({ ...values, name: e.target.value })}
              minLength={2}
              maxLength={60}
              required
              placeholder="Cordless drill"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Category</Label>
              <Select
                items={categoryItems}
                value={values.category}
                onValueChange={(v) => v && setValues({ ...values, category: v as Category })}
              >
                <SelectTrigger className="w-full" aria-label="Category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categoryItems.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Condition</Label>
              <Select
                items={conditionItems}
                value={values.condition}
                onValueChange={(v) => v && setValues({ ...values, condition: v as Condition })}
              >
                <SelectTrigger className="w-full" aria-label="Condition">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {conditionItems.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="tool-description">Short description</Label>
            <Textarea
              id="tool-description"
              value={values.description}
              onChange={(e) => setValues({ ...values, description: e.target.value })}
              maxLength={500}
              rows={3}
              placeholder="18V, two batteries, case included"
            />
            <p className="text-right text-xs text-muted-foreground">{values.description.length}/500</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {toolId ? "Save" : "Add listing"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
