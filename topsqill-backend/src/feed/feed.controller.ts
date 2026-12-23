import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { IsOptional, IsString, IsArray, IsIn, MaxLength, IsInt, Min, Max } from "class-validator";
import { Type } from "class-transformer";
import { FeedService, type FeedFilter } from "./feed.service";
import { HomeService } from "./home.service";
import { CurrentUser, AuthUser, Public } from "../auth/public.decorator";

class CreatePostDto {
  @IsString() @MaxLength(5000) body: string;
  @IsOptional() @IsIn(["update", "listing", "requirement", "project", "job", "insight"]) kind?: string;
  @IsOptional() @IsString() refId?: string;
  @IsOptional() @IsArray() mediaIds?: string[];
}
class EditPostDto { @IsString() @MaxLength(5000) body: string; }
class RepostDto { @IsOptional() @IsString() @MaxLength(3000) body?: string; }
class CommentDto { @IsString() @MaxLength(1000) body: string; }
class FeedQueryDto {
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @IsIn(["following", "listings", "requirements", "projects", "jobs", "insights"]) filter?: FeedFilter;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

@ApiTags("feed")
@Controller("v1")
export class FeedController {
  constructor(private readonly svc: FeedService, private readonly homeSvc: HomeService) {}

  @Get("feed") @ApiOperation({ summary: "Home feed" })
  home(@CurrentUser() user: AuthUser, @Query() q: FeedQueryDto) {
    return this.svc.home(user.id, q.cursor, q.limit, q.filter);
  }

  @Get("home/sidebar") @ApiOperation({ summary: "Home right column: hot localities, jobs for you, new launches" })
  sidebar(@CurrentUser() user: AuthUser) { return this.svc.sidebar(user.id); }

  @Get("home/for-you") @ApiOperation({ summary: "Home right column for this member: enquiries, jobs, buyers, top listings, people" })
  forYou(@CurrentUser() user: AuthUser) { return this.homeSvc.forYou(user.id); }

  @Post("posts")
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePostDto) { return this.svc.createPost(user.id, dto); }

  @Patch("posts/:id")
  edit(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: EditPostDto) { return this.svc.editPost(user.id, id, dto.body); }

  @Delete("posts/:id")
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.deletePost(user.id, id); }

  @Patch("posts/:id/comments/:commentId")
  editComment(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("commentId") commentId: string, @Body() dto: CommentDto) {
    return this.svc.editComment(user.id, id, commentId, dto.body);
  }

  @Delete("posts/:id/comments/:commentId")
  removeComment(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("commentId") commentId: string) {
    return this.svc.deleteComment(user.id, id, commentId);
  }

  @Post("posts/:id/repost") @ApiOperation({ summary: "Repost to my network, optionally with my own words" })
  repost(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: RepostDto) { return this.svc.repost(user.id, id, dto.body); }

  @Post("posts/:id/like")
  like(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.like(user.id, id, true); }

  @Delete("posts/:id/like")
  unlike(@CurrentUser() user: AuthUser, @Param("id") id: string) { return this.svc.like(user.id, id, false); }

  @Post("posts/:id/comments")
  comment(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: CommentDto) {
    return this.svc.comment(user.id, id, dto.body);
  }

  @Public() @Get("posts/:id")
  getPost(@Param("id") id: string, @CurrentUser() user?: AuthUser) { return this.svc.getPost(id, user?.id); }

  @Public() @Get("posts/:id/comments")
  comments(@Param("id") id: string) { return this.svc.comments(id); }
}
