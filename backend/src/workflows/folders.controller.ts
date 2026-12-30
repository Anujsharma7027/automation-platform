import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { IsArray, IsIn, IsMongoId, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user/current-user.decorator';
import type { AuthenticatedRequestUser } from '../auth/decorators/current-user/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth/jwt-auth.guard';
import { FoldersService } from './folders.service';

class FolderNameDto { @IsString() @MinLength(1) @MaxLength(80) name!: string; }
class CreateFolderDto extends FolderNameDto { @IsOptional() @IsIn(['white', 'yellow']) coverVariant?: 'white' | 'yellow'; }
class MoveWorkflowsDto {
  @IsArray() @IsMongoId({ each: true }) workflowIds!: string[];
  @IsOptional() @IsMongoId() folderId?: string | null;
}

@Controller('folders')
@UseGuards(JwtAuthGuard)
export class FoldersController {
  constructor(private readonly folders: FoldersService) {}

  @Get() list(@CurrentUser() user: AuthenticatedRequestUser) { return this.folders.list(user.userId); }
  @Post() create(@CurrentUser() user: AuthenticatedRequestUser, @Body() body: CreateFolderDto) { return this.folders.create(user.userId, body.name, body.coverVariant); }
  @Patch(':id') rename(@CurrentUser() user: AuthenticatedRequestUser, @Param('id') id: string, @Body() body: FolderNameDto) { return this.folders.rename(user.userId, id, body.name); }
  @Delete(':id') remove(@CurrentUser() user: AuthenticatedRequestUser, @Param('id') id: string) { return this.folders.remove(user.userId, id); }
  @Post('move') move(@CurrentUser() user: AuthenticatedRequestUser, @Body() body: MoveWorkflowsDto) { return this.folders.move(user.userId, body.workflowIds, body.folderId ?? null); }
}
