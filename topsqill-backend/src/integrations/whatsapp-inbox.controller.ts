import { Body, Controller, Get, Param, Post, Res, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";
import type { FastifyReply } from "fastify";
import { AdminGuard } from "../auth/jwt.guard";
import { CurrentUser, type AuthUser } from "../auth/public.decorator";
import { WhatsAppInboxService } from "./whatsapp-inbox.service";

class ReplyDto { @IsString() @MaxLength(4000) text: string; }

@ApiTags("admin")
@ApiBearerAuth()
@UseGuards(AdminGuard)          // every route here is admin-only
@Controller("v1/admin/whatsapp")
export class WhatsAppInboxController {
  constructor(private readonly svc: WhatsAppInboxService) {}

  @Get() @ApiOperation({ summary: "People who wrote to Topsqill's WhatsApp number" })
  chats() { return this.svc.chats(); }

  @Get(":id") @ApiOperation({ summary: "One person's messages (marks them read)" })
  chat(@Param("id") id: string) { return this.svc.chat(id); }

  @Post(":id/reply") @ApiOperation({ summary: "Reply on WhatsApp, within 24 hours of their last message" })
  reply(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReplyDto) { return this.svc.reply(user.id, id, dto.text); }

  @Get(":id/file")
  async file(@Param("id") id: string, @Res() reply: FastifyReply) {
    const f = await this.svc.file(id);
    return reply.header("content-type", f.type).header("cache-control", "private, no-store").header("x-content-type-options", "nosniff").send(f.body);
  }
}
