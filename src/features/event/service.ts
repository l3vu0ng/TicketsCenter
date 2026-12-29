import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  commissionRules,
  eventCategories,
  events,
  orders,
  organizationMembers,
  organizations,
  seats,
  ticketHolds,
  users,
  zones,
} from "@/db/schema";
import { appendAuditLog } from "@/lib/audit";
import { uploadEventCover } from "@/lib/storage";
import { buildSeatGrid, SEAT_INSERT_CHUNK_SIZE } from "./seat-grid";
import {
  type CreateEventInput,
  createEventSchema,
  type CreateZoneInput,
  createZoneSchema,
  eventArchiveSchema,
  eventRejectionSchema,
  type GenerateSeatsInput,
  generateSeatsSchema,
  publishEventSchema,
  type UpdateEventInput,
  updateEventSchema,
  updatePublishedEventSchema,
  updatePublishedZonePriceSchema,
  type UpdateZoneInput,
  updateZoneSchema,
  uuidSchema,
} from "./validators";

export class EventServiceError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "EventServiceError";
    this.code = code;
  }
}

function assertUuid(value: string, label: string): void {
  if (!uuidSchema.safeParse(value).success) {
    throw new EventServiceError("VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
}

export async function createEvent(actorId: string, orgId: string, input: CreateEventInput) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  const parsed = createEventSchema.safeParse(input);
  if (!parsed.success) {
    throw new EventServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin sự kiện không hợp lệ.",
    );
  }
  const data = parsed.data;

  const now = new Date();
  if (data.saleStart.getTime() <= now.getTime()) {
    throw new EventServiceError(
      "INVALID_TIME_RANGE",
      "Thời gian mở bán phải lớn hơn thời điểm hiện tại.",
    );
  }

  return db.transaction(async (tx) => {
    const [org] = await tx
      .select({ id: organizations.id, status: organizations.status })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);

    if (!org || org.status !== "APPROVED") {
      throw new EventServiceError(
        "ORG_NOT_APPROVED",
        "Chỉ tổ chức đã được phê duyệt mới có thể tạo sự kiện.",
      );
    }

    const [cat] = await tx
      .select({ id: eventCategories.id })
      .from(eventCategories)
      .where(eq(eventCategories.id, data.categoryId))
      .limit(1);

    if (!cat) {
      throw new EventServiceError("CATEGORY_NOT_FOUND", "Danh mục sự kiện không tồn tại.");
    }

    const [created] = await tx
      .insert(events)
      .values({
        organizationId: orgId,
        categoryId: data.categoryId,
        title: data.title,
        description: data.description,
        venueName: data.venueName,
        venueAddress: data.venueAddress,
        saleStart: data.saleStart,
        saleEnd: data.saleEnd,
        startTime: data.startTime,
        endTime: data.endTime,
        status: "DRAFT",
        version: 1,
      })
      .returning();

    if (!created) {
      throw new EventServiceError("CREATE_FAILED", "Không thể tạo sự kiện.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "EVENT_CREATED",
      entityType: "EVENT",
      entityId: created.id,
      metadata: { organizationId: orgId, title: created.title },
    });

    return created;
  });
}

export type UpdateEventPayload = Partial<UpdateEventInput> & {
  description: string;
  commissionRuleId?: string | null;
};

export async function updateEvent(
  actorId: string,
  orgId: string,
  eventId: string,
  input: UpdateEventPayload,
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(eventId, "Mã sự kiện");
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
      .for("update");

    if (!existing) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (existing.status === "PENDING_APPROVAL" || existing.status === "CANCELLED") {
      throw new EventServiceError(
        "EVENT_LOCKED",
        "Không thể chỉnh sửa sự kiện đang chờ duyệt hoặc đã hủy.",
      );
    }

    if (existing.status === "PUBLISHED") {
      // Only description is editable on PUBLISHED events; reject modifications to locked fields
      const lockedChanged =
        (input.title !== undefined && input.title.trim() !== existing.title) ||
        (input.categoryId !== undefined && input.categoryId !== existing.categoryId) ||
        (input.venueName !== undefined && input.venueName.trim() !== existing.venueName) ||
        (input.venueAddress !== undefined && input.venueAddress.trim() !== existing.venueAddress) ||
        (input.saleStart !== undefined &&
          input.saleStart.getTime() !== existing.saleStart.getTime()) ||
        (input.saleEnd !== undefined && input.saleEnd.getTime() !== existing.saleEnd.getTime()) ||
        (input.startTime !== undefined &&
          input.startTime.getTime() !== existing.startTime.getTime()) ||
        (input.endTime !== undefined && input.endTime.getTime() !== existing.endTime.getTime()) ||
        (input.commissionRuleId !== undefined &&
          input.commissionRuleId !== existing.commissionRuleId);

      if (lockedChanged) {
        throw new EventServiceError(
          "EVENT_LOCKED",
          "Sự kiện đã công khai chỉ cho phép cập nhật mô tả chương trình.",
        );
      }

      const parsed = updatePublishedEventSchema.safeParse({ description: input.description });
      if (!parsed.success) {
        throw new EventServiceError(
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Mô tả sự kiện không hợp lệ.",
        );
      }

      const [updated] = await tx
        .update(events)
        .set({
          description: parsed.data.description,
          version: existing.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(events.id, existing.id))
        .returning();

      if (!updated) {
        throw new EventServiceError("UPDATE_FAILED", "Không thể cập nhật sự kiện.");
      }

      await appendAuditLog(tx, {
        actorId,
        action: "EVENT_UPDATED",
        entityType: "EVENT",
        entityId: updated.id,
        metadata: { organizationId: orgId, publishedDescriptionOnly: true },
      });

      return updated;
    }

    // DRAFT or REJECTED: full metadata/time edits
    const parsed = updateEventSchema.safeParse({
      categoryId: input.categoryId ?? existing.categoryId,
      title: input.title ?? existing.title,
      description: input.description,
      venueName: input.venueName ?? existing.venueName,
      venueAddress: input.venueAddress ?? existing.venueAddress,
      saleStart: input.saleStart ?? existing.saleStart,
      saleEnd: input.saleEnd ?? existing.saleEnd,
      startTime: input.startTime ?? existing.startTime,
      endTime: input.endTime ?? existing.endTime,
    });

    if (!parsed.success) {
      throw new EventServiceError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Thông tin sự kiện không hợp lệ.",
      );
    }
    const data = parsed.data;

    if (data.categoryId !== existing.categoryId) {
      const [cat] = await tx
        .select({ id: eventCategories.id })
        .from(eventCategories)
        .where(eq(eventCategories.id, data.categoryId))
        .limit(1);
      if (!cat) {
        throw new EventServiceError("CATEGORY_NOT_FOUND", "Danh mục sự kiện không tồn tại.");
      }
    }

    const [updated] = await tx
      .update(events)
      .set({
        categoryId: data.categoryId,
        title: data.title,
        description: data.description,
        venueName: data.venueName,
        venueAddress: data.venueAddress,
        saleStart: data.saleStart,
        saleEnd: data.saleEnd,
        startTime: data.startTime,
        endTime: data.endTime,
        version: existing.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(events.id, existing.id))
      .returning();

    if (!updated) {
      throw new EventServiceError("UPDATE_FAILED", "Không thể cập nhật sự kiện.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "EVENT_UPDATED",
      entityType: "EVENT",
      entityId: updated.id,
      metadata: { organizationId: orgId, status: updated.status },
    });

    return updated;
  });
}

export async function updateEventCover(
  actorId: string,
  orgId: string,
  eventId: string,
  fileBuffer: Buffer,
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(eventId, "Mã sự kiện");
  const [precheck] = await db
    .select({
      id: events.id,
      status: events.status,
      coverStoragePath: events.coverStoragePath,
    })
    .from(events)
    .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
    .limit(1);

  if (!precheck) {
    throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
  }

  if (precheck.status === "PENDING_APPROVAL" || precheck.status === "CANCELLED") {
    throw new EventServiceError(
      "EVENT_LOCKED",
      "Không thể thay đổi ảnh bìa khi sự kiện đang chờ duyệt hoặc đã hủy.",
    );
  }

  let uploaded: { url: string; storagePath: string };
  try {
    uploaded = await uploadEventCover(eventId, fileBuffer, precheck.coverStoragePath);
  } catch (err) {
    throw new EventServiceError(
      "COVER_UPLOAD_FAILED",
      err instanceof Error ? err.message : "Tải ảnh bìa thất bại.",
    );
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
      .for("update");

    if (!existing) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (existing.status === "PENDING_APPROVAL" || existing.status === "CANCELLED") {
      throw new EventServiceError(
        "EVENT_LOCKED",
        "Không thể thay đổi ảnh bìa khi sự kiện đang chờ duyệt hoặc đã hủy.",
      );
    }

    const [updated] = await tx
      .update(events)
      .set({
        coverImageUrl: uploaded.url,
        coverStoragePath: uploaded.storagePath,
        version: existing.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(events.id, existing.id))
      .returning();

    if (!updated) {
      throw new EventServiceError("UPDATE_FAILED", "Không thể lưu đường dẫn ảnh bìa.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "EVENT_COVER_UPDATED",
      entityType: "EVENT",
      entityId: updated.id,
      metadata: { organizationId: orgId, coverStoragePath: uploaded.storagePath },
    });

    return updated;
  });
}

export async function deleteDraftEvent(actorId: string, orgId: string, eventId: string) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(eventId, "Mã sự kiện");
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
      .for("update");

    if (!existing) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (existing.status !== "DRAFT") {
      throw new EventServiceError(
        "EVENT_NOT_DRAFT",
        "Chỉ có thể xóa sự kiện đang ở trạng thái Bản nháp (DRAFT).",
      );
    }

    const [holdCountRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(ticketHolds)
      .where(eq(ticketHolds.eventId, existing.id));

    if ((holdCountRow?.count ?? 0) > 0) {
      throw new EventServiceError(
        "EVENT_HAS_TRANSACTIONS",
        "Không thể xóa sự kiện đã phát sinh lượt giữ chỗ.",
      );
    }

    const [orderCountRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.eventId, existing.id));

    if ((orderCountRow?.count ?? 0) > 0) {
      throw new EventServiceError(
        "EVENT_HAS_TRANSACTIONS",
        "Không thể xóa sự kiện đã phát sinh đơn hàng.",
      );
    }

    await tx.delete(events).where(eq(events.id, existing.id));

    await appendAuditLog(tx, {
      actorId,
      action: "EVENT_DELETED",
      entityType: "EVENT",
      entityId: existing.id,
      metadata: { organizationId: orgId, title: existing.title },
    });

    return { id: existing.id };
  });
}

export async function createZone(
  actorId: string,
  orgId: string,
  eventId: string,
  input: CreateZoneInput,
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(eventId, "Mã sự kiện");
  const parsed = createZoneSchema.safeParse(input);
  if (!parsed.success) {
    throw new EventServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin khu vực không hợp lệ.",
    );
  }
  const data = parsed.data;

  return db.transaction(async (tx) => {
    const [ev] = await tx
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
      .for("update");

    if (!ev) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (ev.status !== "DRAFT" && ev.status !== "REJECTED") {
      throw new EventServiceError(
        "EVENT_LOCKED",
        "Chỉ được thêm khu vực vé khi sự kiện đang ở trạng thái Bản nháp hoặc Bị từ chối.",
      );
    }

    const [duplicate] = await tx
      .select({ id: zones.id })
      .from(zones)
      .where(and(eq(zones.eventId, ev.id), eq(zones.name, data.name)))
      .limit(1);

    if (duplicate) {
      throw new EventServiceError("ZONE_NAME_EXISTS", `Tên khu vực "${data.name}" đã tồn tại.`);
    }

    const [created] = await tx
      .insert(zones)
      .values({
        eventId: ev.id,
        name: data.name,
        type: data.type,
        price: data.price,
        capacity: data.type === "STANDING" ? (data.capacity ?? null) : null,
      })
      .returning();

    if (!created) {
      throw new EventServiceError("CREATE_FAILED", "Không thể tạo khu vực vé.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "ZONE_CREATED",
      entityType: "ZONE",
      entityId: created.id,
      metadata: { eventId: ev.id, name: created.name, type: created.type, price: created.price },
    });

    return created;
  });
}

export async function updateZone(
  actorId: string,
  orgId: string,
  eventId: string,
  zoneId: string,
  input: UpdateZoneInput,
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(eventId, "Mã sự kiện");
  assertUuid(zoneId, "Mã khu vực");
  return db.transaction(async (tx) => {
    const [ev] = await tx
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
      .for("update");

    if (!ev) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    const [zone] = await tx
      .select()
      .from(zones)
      .where(and(eq(zones.id, zoneId), eq(zones.eventId, ev.id)))
      .for("update");

    if (!zone) {
      throw new EventServiceError("ZONE_NOT_FOUND", "Không tìm thấy khu vực vé.");
    }

    if (ev.status === "PENDING_APPROVAL" || ev.status === "CANCELLED") {
      throw new EventServiceError(
        "EVENT_LOCKED",
        "Không thể chỉnh sửa khu vực khi sự kiện đang chờ duyệt hoặc đã hủy.",
      );
    }

    if (ev.status === "PUBLISHED") {
      if (input.name !== undefined && input.name.trim() !== zone.name) {
        throw new EventServiceError(
          "ZONE_LAYOUT_LOCKED",
          "Sự kiện đã công khai không thể đổi tên khu vực (chỉ được sửa giá vé).",
        );
      }
      if (input.capacity !== undefined && input.capacity !== zone.capacity) {
        throw new EventServiceError(
          "ZONE_LAYOUT_LOCKED",
          "Sự kiện đã công khai không thể đổi sức chứa khu vực (chỉ được sửa giá vé).",
        );
      }

      const parsedPrice = updatePublishedZonePriceSchema.safeParse({ price: input.price });
      if (!parsedPrice.success) {
        throw new EventServiceError(
          "VALIDATION_ERROR",
          parsedPrice.error.issues[0]?.message ?? "Giá vé không hợp lệ.",
        );
      }

      const [updated] = await tx
        .update(zones)
        .set({
          price: parsedPrice.data.price,
          updatedAt: new Date(),
        })
        .where(eq(zones.id, zone.id))
        .returning();

      if (!updated) {
        throw new EventServiceError("UPDATE_FAILED", "Không thể cập nhật giá khu vực.");
      }

      await appendAuditLog(tx, {
        actorId,
        action: "ZONE_PRICE_UPDATED",
        entityType: "ZONE",
        entityId: updated.id,
        metadata: { eventId: ev.id, oldPrice: zone.price, newPrice: updated.price },
      });

      return updated;
    }

    // DRAFT or REJECTED
    const parsed = updateZoneSchema.safeParse(input);
    if (!parsed.success) {
      throw new EventServiceError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Thông tin khu vực không hợp lệ.",
      );
    }

    const nextName = parsed.data.name ?? zone.name;
    if (nextName !== zone.name) {
      const [duplicate] = await tx
        .select({ id: zones.id })
        .from(zones)
        .where(and(eq(zones.eventId, ev.id), eq(zones.name, nextName)))
        .limit(1);

      if (duplicate) {
        throw new EventServiceError("ZONE_NAME_EXISTS", `Tên khu vực "${nextName}" đã tồn tại.`);
      }
    }

    let nextCapacity: number | null = zone.capacity;
    if (zone.type === "STANDING") {
      nextCapacity = parsed.data.capacity ?? zone.capacity;
      if (nextCapacity == null || nextCapacity < 1) {
        throw new EventServiceError("VALIDATION_ERROR", "Khu đứng tự do bắt buộc phải có sức chứa.");
      }
      const minRequired = zone.heldQuantity + zone.soldQuantity;
      if (nextCapacity < minRequired) {
        throw new EventServiceError(
          "CAPACITY_BELOW_ALLOCATED",
          `Sức chứa không thể nhỏ hơn số vé đang giữ/đã bán (${minRequired}).`,
        );
      }
    } else {
      nextCapacity = null;
    }

    const [updated] = await tx
      .update(zones)
      .set({
        name: nextName,
        price: parsed.data.price,
        capacity: nextCapacity,
        updatedAt: new Date(),
      })
      .where(eq(zones.id, zone.id))
      .returning();

    if (!updated) {
      throw new EventServiceError("UPDATE_FAILED", "Không thể cập nhật khu vực.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "ZONE_UPDATED",
      entityType: "ZONE",
      entityId: updated.id,
      metadata: {
        eventId: ev.id,
        name: updated.name,
        price: updated.price,
        capacity: updated.capacity,
      },
    });

    return updated;
  });
}

export async function deleteZone(
  actorId: string,
  orgId: string,
  eventId: string,
  zoneId: string,
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(eventId, "Mã sự kiện");
  assertUuid(zoneId, "Mã khu vực");
  return db.transaction(async (tx) => {
    const [ev] = await tx
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
      .for("update");

    if (!ev) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (ev.status !== "DRAFT" && ev.status !== "REJECTED") {
      throw new EventServiceError(
        "EVENT_LOCKED",
        "Chỉ được xóa khu vực khi sự kiện đang ở trạng thái Bản nháp hoặc Bị từ chối.",
      );
    }

    const [zone] = await tx
      .select()
      .from(zones)
      .where(and(eq(zones.id, zoneId), eq(zones.eventId, ev.id)))
      .for("update");

    if (!zone) {
      throw new EventServiceError("ZONE_NOT_FOUND", "Không tìm thấy khu vực vé.");
    }

    await tx.delete(zones).where(eq(zones.id, zone.id));

    await appendAuditLog(tx, {
      actorId,
      action: "ZONE_DELETED",
      entityType: "ZONE",
      entityId: zone.id,
      metadata: { eventId: ev.id, name: zone.name },
    });

    return { id: zone.id };
  });
}

export async function generateSeatsForZone(
  actorId: string,
  orgId: string,
  eventId: string,
  zoneId: string,
  input: GenerateSeatsInput,
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(eventId, "Mã sự kiện");
  assertUuid(zoneId, "Mã khu vực");
  const parsed = generateSeatsSchema.safeParse(input);
  if (!parsed.success) {
    throw new EventServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Cấu hình sơ đồ ghế không hợp lệ.",
    );
  }

  const grid = buildSeatGrid(parsed.data.rows, parsed.data.seatsPerRow);

  return db.transaction(async (tx) => {
    const [ev] = await tx
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
      .for("update");

    if (!ev) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (ev.status !== "DRAFT" && ev.status !== "REJECTED") {
      throw new EventServiceError(
        "EVENT_LOCKED",
        "Chỉ được tạo sơ đồ ghế khi sự kiện đang ở trạng thái Bản nháp hoặc Bị từ chối.",
      );
    }

    const [zone] = await tx
      .select()
      .from(zones)
      .where(and(eq(zones.id, zoneId), eq(zones.eventId, ev.id)))
      .for("update");

    if (!zone) {
      throw new EventServiceError("ZONE_NOT_FOUND", "Không tìm thấy khu vực vé.");
    }

    if (zone.type !== "SEATED") {
      throw new EventServiceError(
        "INVALID_ZONE_TYPE",
        "Chỉ khu vực có ghế ngồi (SEATED) mới có thể tạo sơ đồ ghế.",
      );
    }

    await tx.delete(seats).where(eq(seats.zoneId, zone.id));

    for (let i = 0; i < grid.length; i += SEAT_INSERT_CHUNK_SIZE) {
      const chunk = grid.slice(i, i + SEAT_INSERT_CHUNK_SIZE);
      await tx.insert(seats).values(
        chunk.map((item) => ({
          zoneId: zone.id,
          rowName: item.rowName,
          seatNumber: item.seatNumber,
          label: item.label,
          status: "AVAILABLE",
        })),
      );
    }

    await appendAuditLog(tx, {
      actorId,
      action: "ZONE_SEATS_GENERATED",
      entityType: "ZONE",
      entityId: zone.id,
      metadata: {
        eventId: ev.id,
        rows: parsed.data.rows,
        seatsPerRow: parsed.data.seatsPerRow,
        seatCount: grid.length,
      },
    });

    return {
      zoneId: zone.id,
      rows: parsed.data.rows,
      seatsPerRow: parsed.data.seatsPerRow,
      seatCount: grid.length,
    };
  });
}

async function assertEventPublishableInventory(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ev: { id: string; coverImageUrl: string | null },
) {
  if (!ev.coverImageUrl || ev.coverImageUrl.trim() === "") {
    throw new EventServiceError(
      "MISSING_COVER_IMAGE",
      "Sự kiện bắt buộc phải có ảnh bìa trước khi gửi duyệt hoặc công khai.",
    );
  }

  const eventZones = await tx
    .select({ id: zones.id, name: zones.name, type: zones.type })
    .from(zones)
    .where(eq(zones.eventId, ev.id));

  if (eventZones.length === 0) {
    throw new EventServiceError(
      "MISSING_ZONES",
      "Sự kiện bắt buộc phải có ít nhất 1 khu vực vé.",
    );
  }

  const seatedZones = eventZones.filter((z) => z.type === "SEATED");
  if (seatedZones.length > 0) {
    const seatCounts = await tx
      .select({
        zoneId: seats.zoneId,
        count: sql<number>`count(*)::int`,
      })
      .from(seats)
      .where(
        inArray(
          seats.zoneId,
          seatedZones.map((z) => z.id),
        ),
      )
      .groupBy(seats.zoneId);

    const countMap = new Map(seatCounts.map((r) => [r.zoneId, r.count]));
    const emptyZone = seatedZones.find((z) => (countMap.get(z.id) ?? 0) === 0);
    if (emptyZone) {
      throw new EventServiceError(
        "EMPTY_SEATED_ZONE",
        `Khu vực có ghế "${emptyZone.name}" chưa có ghế nào. Vui lòng tạo sơ đồ ghế trước.`,
      );
    }
  }
}

export async function submitEventForApproval(actorId: string, orgId: string, eventId: string) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(orgId, "Mã tổ chức");
  assertUuid(eventId, "Mã sự kiện");
  return db.transaction(async (tx) => {
    const [ev] = await tx
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizationId, orgId)))
      .for("update");

    if (!ev) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (ev.status !== "DRAFT" && ev.status !== "REJECTED") {
      throw new EventServiceError(
        "INVALID_STATE",
        "Chỉ sự kiện ở trạng thái Bản nháp hoặc Bị từ chối mới có thể gửi duyệt.",
      );
    }

    await assertEventPublishableInventory(tx, ev);

    const [updated] = await tx
      .update(events)
      .set({
        status: "PENDING_APPROVAL",
        rejectionReason: null,
        version: ev.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(events.id, ev.id))
      .returning();

    if (!updated) {
      throw new EventServiceError("UPDATE_FAILED", "Không thể gửi duyệt sự kiện.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: "EVENT_SUBMITTED",
      entityType: "EVENT",
      entityId: updated.id,
      metadata: { organizationId: orgId },
    });

    return updated;
  });
}

export async function publishEvent(adminId: string, eventId: string, commissionRuleId: string) {
  assertUuid(adminId, "Mã quản trị viên");
  const parsed = publishEventSchema.safeParse({ eventId, commissionRuleId });
  if (!parsed.success) {
    throw new EventServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Thông tin phê duyệt sự kiện không hợp lệ.",
    );
  }
  return db.transaction(async (tx) => {
    const [ev] = await tx
      .select()
      .from(events)
      .where(eq(events.id, eventId))
      .for("update");

    if (!ev) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (ev.status !== "PENDING_APPROVAL") {
      throw new EventServiceError(
        "INVALID_STATE",
        "Chỉ có thể phê duyệt sự kiện đang ở trạng thái Chờ duyệt.",
      );
    }

    const [org] = await tx
      .select({ id: organizations.id, status: organizations.status })
      .from(organizations)
      .where(eq(organizations.id, ev.organizationId))
      .limit(1);

    if (!org || org.status !== "APPROVED") {
      throw new EventServiceError(
        "ORG_NOT_APPROVED",
        "Tổ chức của sự kiện này chưa ở trạng thái Đã duyệt.",
      );
    }

    await assertEventPublishableInventory(tx, ev);

    const [rule] = await tx
      .select()
      .from(commissionRules)
      .where(
        and(
          eq(commissionRules.id, commissionRuleId),
          eq(commissionRules.organizationId, ev.organizationId),
        ),
      )
      .limit(1)
      .for("share");

    if (!rule) {
      throw new EventServiceError(
        "INVALID_COMMISSION_RULE",
        "Chính sách hoa hồng không tồn tại hoặc không thuộc tổ chức của sự kiện này.",
      );
    }

    const nowMs = Date.now();
    const fromMs = rule.effectiveFrom.getTime();
    const toMs = rule.effectiveTo.getTime();
    const startMs = ev.startTime.getTime();

    const coversNow = fromMs <= nowMs && nowMs < toMs;
    const coversEventStart = fromMs <= startMs && startMs < toMs;

    if (!coversNow || !coversEventStart) {
      throw new EventServiceError(
        "COMMISSION_RULE_OUT_OF_WINDOW",
        "Chính sách hoa hồng phải có hiệu lực tại cả thời điểm duyệt hiện tại và thời điểm bắt đầu sự kiện.",
      );
    }

    const [updated] = await tx
      .update(events)
      .set({
        status: "PUBLISHED",
        commissionRuleId: rule.id,
        rejectionReason: null,
        version: ev.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(events.id, ev.id))
      .returning();

    if (!updated) {
      throw new EventServiceError("UPDATE_FAILED", "Không thể công khai sự kiện.");
    }

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "EVENT_PUBLISHED",
      entityType: "EVENT",
      entityId: updated.id,
      metadata: {
        organizationId: ev.organizationId,
        commissionRuleId: rule.id,
        ratePercent: rule.ratePercent,
        fixedFee: rule.fixedFee,
      },
    });

    return updated;
  });
}

export async function rejectEvent(adminId: string, eventId: string, reason: string) {
  assertUuid(adminId, "Mã quản trị viên");
  assertUuid(eventId, "Mã sự kiện");
  const parsed = eventRejectionSchema.safeParse({ reason });
  if (!parsed.success) {
    throw new EventServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Lý do từ chối không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const [ev] = await tx
      .select()
      .from(events)
      .where(eq(events.id, eventId))
      .for("update");

    if (!ev) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    if (ev.status !== "PENDING_APPROVAL") {
      throw new EventServiceError(
        "INVALID_STATE",
        "Chỉ có thể từ chối sự kiện đang ở trạng thái Chờ duyệt.",
      );
    }

    const [updated] = await tx
      .update(events)
      .set({
        status: "REJECTED",
        rejectionReason: parsed.data.reason,
        version: ev.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(events.id, ev.id))
      .returning();

    if (!updated) {
      throw new EventServiceError("UPDATE_FAILED", "Không thể từ chối sự kiện.");
    }

    await appendAuditLog(tx, {
      actorId: adminId,
      action: "EVENT_REJECTED",
      entityType: "EVENT",
      entityId: updated.id,
      metadata: { organizationId: ev.organizationId, reason: parsed.data.reason },
    });

    return updated;
  });
}

export async function setEventArchiveState(
  actorId: string,
  eventId: string,
  input: { archived: boolean; reason?: string },
) {
  assertUuid(actorId, "Mã người dùng");
  assertUuid(eventId, "Mã sự kiện");
  const parsed = eventArchiveSchema.safeParse(input);
  if (!parsed.success) {
    throw new EventServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Dữ liệu lưu trữ không hợp lệ.",
    );
  }

  return db.transaction(async (tx) => {
    const [ev] = await tx
      .select()
      .from(events)
      .where(eq(events.id, eventId))
      .for("update");

    if (!ev) {
      throw new EventServiceError("NOT_FOUND", "Không tìm thấy sự kiện.");
    }

    // Verify actor is active ADMIN or active MANAGER of ev.organizationId
    const [actor] = await tx
      .select({
        id: users.id,
        platformRole: users.platformRole,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, actorId))
      .limit(1);

    if (!actor || actor.status !== "ACTIVE") {
      throw new EventServiceError("FORBIDDEN", "Tài khoản không hợp lệ hoặc đã bị vô hiệu hóa.");
    }

    let authorized = actor.platformRole === "ADMIN";
    if (!authorized) {
      const [membership] = await tx
        .select({ id: organizationMembers.id })
        .from(organizationMembers)
        .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
        .where(
          and(
            eq(organizationMembers.organizationId, ev.organizationId),
            eq(organizationMembers.userId, actorId),
            eq(organizationMembers.role, "MANAGER"),
            eq(organizationMembers.active, true),
            eq(organizations.status, "APPROVED"),
          ),
        )
        .limit(1);
      authorized = Boolean(membership);
    }

    if (!authorized) {
      throw new EventServiceError(
        "FORBIDDEN",
        "Bạn không có quyền lưu trữ/khôi phục sự kiện này.",
      );
    }

    const reasonClean = parsed.data.reason?.trim() ? parsed.data.reason.trim() : null;
    const [updated] = await tx
      .update(events)
      .set({
        archivedAt: parsed.data.archived ? new Date() : null,
        archivedBy: parsed.data.archived ? actorId : null,
        archiveReason: parsed.data.archived ? reasonClean : null,
        version: ev.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(events.id, ev.id))
      .returning();

    if (!updated) {
      throw new EventServiceError("UPDATE_FAILED", "Không thể cập nhật trạng thái lưu trữ.");
    }

    await appendAuditLog(tx, {
      actorId,
      action: parsed.data.archived ? "EVENT_ARCHIVED" : "EVENT_UNARCHIVED",
      entityType: "EVENT",
      entityId: updated.id,
      metadata: {
        organizationId: ev.organizationId,
        archived: parsed.data.archived,
        reason: reasonClean,
        preservedStatus: updated.status,
      },
    });

    return updated;
  });
}
