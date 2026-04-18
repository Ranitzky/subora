"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  createCategory,
  createSubscription,
  deleteCategory,
  deleteSubscription,
  dismissReminder,
  markReminderViewed,
  renameCategory,
  updateSettings,
  updateSubscription
} from "@/lib/repository";
import {
  categoryInputSchema,
  categoryRenameInputSchema,
  objectFromFormData,
  settingsInputSchema,
  subscriptionInputSchema
} from "@/lib/validators";

function revalidateApp() {
  revalidatePath("/");
  revalidatePath("/subscriptions");
  revalidatePath("/calendar");
  revalidatePath("/settings");
}

export async function createSubscriptionAction(formData: FormData) {
  const input = subscriptionInputSchema.parse(objectFromFormData(formData));
  const id = await createSubscription(input);
  revalidateApp();
  redirect(`/subscriptions/${id}/edit`);
}

export async function updateSubscriptionAction(id: string, formData: FormData) {
  const input = subscriptionInputSchema.parse(objectFromFormData(formData));
  await updateSubscription(id, input);
  revalidateApp();
  redirect("/subscriptions");
}

export async function deleteSubscriptionAction(id: string) {
  await deleteSubscription(id);
  revalidateApp();
  redirect("/subscriptions");
}

export async function updateSettingsAction(formData: FormData) {
  const input = settingsInputSchema.parse(objectFromFormData(formData));
  await updateSettings(input);
  revalidateApp();
}

export async function createCategoryAction(formData: FormData) {
  const input = categoryInputSchema.parse(objectFromFormData(formData));
  await createCategory(input);
  revalidateApp();
}

export async function renameCategoryAction(id: string, formData: FormData) {
  const input = categoryRenameInputSchema.parse(objectFromFormData(formData));
  await renameCategory(id, input.name);
  revalidateApp();
}

export async function deleteCategoryAction(id: string) {
  await deleteCategory(id);
  revalidateApp();
}

export async function dismissReminderAction(id: string) {
  await dismissReminder(id);
  revalidateApp();
}

export async function markReminderViewedAction(id: string) {
  await markReminderViewed(id);
  revalidateApp();
}
