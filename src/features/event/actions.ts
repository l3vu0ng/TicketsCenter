"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { MAX_COVER_BYTES } from "@/lib/image-inspect";
import { AuthGuardError, requireAdmin, requireOrgMember, requireUser } from "@/lib/session";
import { parseVnLocalToUtc } from "@/lib/time";
import {
  createEvent,
  createZone,
  deleteDraftEvent,
  deleteZone,
  EventServiceError,
  generateSeatsForZone,
  publishEvent,
  rejectEvent,
  setEventArchiveState,
  submitEventForApproval,
  updateEvent,
  updateEventCover,
  updateZone,
} from "./service";
import { parseStrictIntegerInput, type ZoneType } from "./validators";

function mapError(err: unknown): ActionResult<never> {
  if (err instanceof AuthGuardError) {
    return fail(err.message, err.code);
  }
  if (err instanceof EventServiceError) {
    return fail(err.message, err.code);
  }
  console.error("[event/actions]", err);
  return fail("Đã xảy ra lỗi hệ thống. Vui lòng thử lại.");
}

function revalidateEventPaths(eventId?: string) {
  revalidatePath("/organizer/events");
  if (eventId) {
    revalidatePath(`/organizer/events/${eventId}`);
  }
  revalidatePath("/admin/events");
  revalidatePath("/");
}

function parseVnDatetimeField(value: string, fieldLabel: string): Date {
  try {
    return parseVnLocalToUtc(value);
  } catch {
    throw new EventServiceError("VALIDATION_ERROR", `${fieldLabel} không đúng định dạng ngày giờ.`);
  }
}

export async function createEventAction(input: {
  orgId: string;
  categoryId: string;
  title: string;
  description: string;
  venueName: string;
  venueAddress: string;
  saleStartLocal: string;
  saleEndLocal: string;
  startTimeLocal: string;
  endTimeLocal: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const created = await createEvent(user.id, input.orgId, {
      categoryId: input.categoryId,
      title: input.title,
      description: input.description,
      venueName: input.venueName,
      venueAddress: input.venueAddress,
      saleStart: parseVnDatetimeField(input.saleStartLocal, "Thời gian mở bán"),
      saleEnd: parseVnDatetimeField(input.saleEndLocal, "Thời gian kết thúc bán"),
      startTime: parseVnDatetimeField(input.startTimeLocal, "Thời gian bắt đầu sự kiện"),
      endTime: parseVnDatetimeField(input.endTimeLocal, "Thời gian kết thúc sự kiện"),
    });
    revalidateEventPaths(created.id);
    return ok({ id: created.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function updateEventAction(input: {
  orgId: string;
  eventId: string;
  publishedOnly?: boolean;
  categoryId?: string;
  title?: string;
  description: string;
  venueName?: string;
  venueAddress?: string;
  saleStartLocal?: string;
  saleEndLocal?: string;
  startTimeLocal?: string;
  endTimeLocal?: string;
}): Promise<ActionResult<{ id: string; version: number }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const updated = await updateEvent(
      user.id,
      input.orgId,
      input.eventId,
      input.publishedOnly
        ? { description: input.description }
        : {
            categoryId: input.categoryId,
            title: input.title,
            description: input.description,
            venueName: input.venueName,
            venueAddress: input.venueAddress,
            saleStart: input.saleStartLocal
              ? parseVnDatetimeField(input.saleStartLocal, "Thời gian mở bán")
              : undefined,
            saleEnd: input.saleEndLocal
              ? parseVnDatetimeField(input.saleEndLocal, "Thời gian kết thúc bán")
              : undefined,
            startTime: input.startTimeLocal
              ? parseVnDatetimeField(input.startTimeLocal, "Thời gian bắt đầu sự kiện")
              : undefined,
            endTime: input.endTimeLocal
              ? parseVnDatetimeField(input.endTimeLocal, "Thời gian kết thúc sự kiện")
              : undefined,
          },
    );
    revalidateEventPaths(updated.id);
    return ok({ id: updated.id, version: updated.version });
  } catch (err) {
    return mapError(err);
  }
}

export async function uploadEventCoverAction(
  formData: FormData,
): Promise<ActionResult<{ coverImageUrl: string }>> {
  try {
    const orgId = String(formData.get("orgId") ?? "").trim();
    const eventId = String(formData.get("eventId") ?? "").trim();
    const file = formData.get("cover");

    if (!orgId || !eventId) {
      return fail("Thiếu thông tin tổ chức hoặc sự kiện.", "VALIDATION_ERROR");
    }

    const { user } = await requireOrgMember(orgId, ["MANAGER"]);

    if (!(file instanceof File) || file.size === 0) {
      return fail("Vui lòng chọn tệp ảnh bìa (PNG, JPEG hoặc WEBP, tối đa 5 MB).", "VALIDATION_ERROR");
    }

    if (file.size > MAX_COVER_BYTES) {
      return fail("Dung lượng ảnh bìa vượt quá giới hạn 5 MiB.", "VALIDATION_ERROR");
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const updated = await updateEventCover(user.id, orgId, eventId, buffer);
    revalidateEventPaths(updated.id);
    return ok({ coverImageUrl: updated.coverImageUrl ?? "" });
  } catch (err) {
    return mapError(err);
  }
}

export async function deleteDraftEventAction(input: {
  orgId: string;
  eventId: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const deleted = await deleteDraftEvent(user.id, input.orgId, input.eventId);
    revalidateEventPaths(input.eventId);
    return ok(deleted);
  } catch (err) {
    return mapError(err);
  }
}

export async function createZoneAction(input: {
  orgId: string;
  eventId: string;
  name: string;
  type: ZoneType;
  priceInput: string;
  capacityInput?: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const price = parseStrictIntegerInput(input.priceInput);
    if (price === null) {
      return fail("Giá vé phải là số nguyên không âm (VND).", "VALIDATION_ERROR");
    }
    let capacity: number | null = null;
    if (input.type === "STANDING") {
      capacity = parseStrictIntegerInput(input.capacityInput);
      if (capacity === null) {
        return fail("Sức chứa khu đứng phải là số nguyên từ 1 đến 10.000.000.", "VALIDATION_ERROR");
      }
    }

    const created = await createZone(user.id, input.orgId, input.eventId, {
      name: input.name,
      type: input.type,
      price,
      capacity,
    });
    revalidateEventPaths(input.eventId);
    return ok({ id: created.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function updateZoneAction(input: {
  orgId: string;
  eventId: string;
  zoneId: string;
  priceOnly?: boolean;
  name?: string;
  priceInput: string;
  capacityInput?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const price = parseStrictIntegerInput(input.priceInput);
    if (price === null) {
      return fail("Giá vé phải là số nguyên không âm (VND).", "VALIDATION_ERROR");
    }

    let capacity: number | null | undefined;
    if (!input.priceOnly && input.capacityInput !== undefined && input.capacityInput !== null) {
      const parsedCap = parseStrictIntegerInput(input.capacityInput);
      if (parsedCap === null) {
        return fail("Sức chứa khu đứng phải là số nguyên từ 1 đến 10.000.000.", "VALIDATION_ERROR");
      }
      capacity = parsedCap;
    }

    const updated = await updateZone(
      user.id,
      input.orgId,
      input.eventId,
      input.zoneId,
      input.priceOnly
        ? { price }
        : {
            name: input.name,
            price,
            capacity,
          },
    );
    revalidateEventPaths(input.eventId);
    return ok({ id: updated.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function deleteZoneAction(input: {
  orgId: string;
  eventId: string;
  zoneId: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const deleted = await deleteZone(user.id, input.orgId, input.eventId, input.zoneId);
    revalidateEventPaths(input.eventId);
    return ok(deleted);
  } catch (err) {
    return mapError(err);
  }
}

export async function generateSeatsForZoneAction(input: {
  orgId: string;
  eventId: string;
  zoneId: string;
  rowsInput: string;
  seatsPerRowInput: string;
}): Promise<ActionResult<{ seatCount: number }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const rows = parseStrictIntegerInput(input.rowsInput);
    const seatsPerRow = parseStrictIntegerInput(input.seatsPerRowInput);
    if (rows === null || seatsPerRow === null) {
      return fail("Số hàng và số ghế mỗi hàng phải là số nguyên dương.", "VALIDATION_ERROR");
    }

    const result = await generateSeatsForZone(user.id, input.orgId, input.eventId, input.zoneId, {
      rows,
      seatsPerRow,
    });
    revalidateEventPaths(input.eventId);
    return ok({ seatCount: result.seatCount });
  } catch (err) {
    return mapError(err);
  }
}

export async function submitEventForApprovalAction(input: {
  orgId: string;
  eventId: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const { user } = await requireOrgMember(input.orgId, ["MANAGER"]);
    const updated = await submitEventForApproval(user.id, input.orgId, input.eventId);
    revalidateEventPaths(updated.id);
    return ok({ id: updated.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function publishEventAction(input: {
  eventId: string;
  commissionRuleId: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const admin = await requireAdmin();
    const updated = await publishEvent(admin.id, input.eventId, input.commissionRuleId);
    revalidateEventPaths(updated.id);
    return ok({ id: updated.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function rejectEventAction(input: {
  eventId: string;
  reason: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const admin = await requireAdmin();
    const updated = await rejectEvent(admin.id, input.eventId, input.reason);
    revalidateEventPaths(updated.id);
    return ok({ id: updated.id });
  } catch (err) {
    return mapError(err);
  }
}

export async function setEventArchiveStateAction(input: {
  eventId: string;
  archived: boolean;
  reason?: string;
}): Promise<ActionResult<{ id: string; archived: boolean }>> {
  try {
    const user = await requireUser();
    const updated = await setEventArchiveState(user.id, input.eventId, {
      archived: input.archived,
      reason: input.reason,
    });
    revalidateEventPaths(updated.id);
    return ok({ id: updated.id, archived: updated.archivedAt !== null });
  } catch (err) {
    return mapError(err);
  }
}
