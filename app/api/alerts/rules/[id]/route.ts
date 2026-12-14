import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// PATCH - обновить правило
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const body = await request.json();
    const { enabled, ...updateData } = body;

    const rule = await prisma.alertRule.update({
      where: { id: params.id },
      data: {
        ...(enabled !== undefined && { enabled }),
        ...updateData,
      },
    });

    return NextResponse.json({ rule });
  } catch (error) {
    console.error("Ошибка обновления правила:", error);
    return NextResponse.json(
      { error: "Ошибка обновления правила" },
      { status: 500 }
    );
  }
}

// DELETE - удалить правило
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await prisma.alertRule.delete({
      where: { id: params.id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Ошибка удаления правила:", error);
    return NextResponse.json(
      { error: "Ошибка удаления правила" },
      { status: 500 }
    );
  }
}


