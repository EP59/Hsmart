import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuditInterceptor } from './audit';
import { AccessGuard, AuthRequest, Roles } from './auth';
import { ClinicalService, LabService, PharmacyService } from './clinical';
import { RadiologyService } from './radiology';

@Controller('api')
@UseGuards(AccessGuard)
@UseInterceptors(AuditInterceptor)
export class ClinicalController {
  constructor(@Inject(ClinicalService) private clinical: ClinicalService) {}

  @Get('patients/:id/record')
  @Roles('admin', 'doctor', 'nursing', 'admission', 'lab', 'pharmacy')
  record(@Param('id') id: string) {
    return this.clinical.patientRecord(id);
  }

  @Post('admissions/:id/notes')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  createNote(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.clinical.createNote(req.user, id, body);
  }

  @Put('notes/:id')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  updateNote(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.clinical.updateNote(req.user, id, body);
  }

  @Post('admissions/:id/vitals')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  createVitals(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.clinical.createVitals(req.user, id, body);
  }

  @Put('vitals/:id')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  updateVitals(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.clinical.updateVitals(req.user, id, body);
  }

  @Post('admissions/:id/diagnoses')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  createDiagnosis(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.clinical.createDiagnosis(req.user, id, body);
  }

  @Put('diagnoses/:id')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  updateDiagnosis(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.clinical.updateDiagnosis(req.user, id, body);
  }

  @Post('media/:entityType/:entityId')
  @Roles('admin', 'doctor', 'nursing', 'lab', 'admission', 'imaging')
  uploadAttachment(
    @Req() req: AuthRequest,
    @Param('entityType') entityType: string,
    @Param('entityId') entityId: string,
    @Body() body: unknown,
  ) {
    return this.clinical.uploadAttachment(req.user, entityType, entityId, body);
  }

  @Get('media/:entityType/:entityId')
  @Roles('admin', 'doctor', 'nursing', 'lab', 'admission', 'pharmacy', 'imaging')
  getAttachments(@Param('entityType') entityType: string, @Param('entityId') entityId: string) {
    return this.clinical.getAttachments(entityType, entityId);
  }

  @Post('triage')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  createTriage(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.clinical.createTriage(req.user, body);
  }

  @Put('triage/:id')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  updateTriage(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.clinical.updateTriage(req.user, id, body);
  }

  @Get('triage')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  triageQueue() {
    return this.clinical.triageQueue();
  }
}

@Controller('api')
@UseGuards(AccessGuard)
@UseInterceptors(AuditInterceptor)
export class LabController {
  constructor(@Inject(LabService) private lab: LabService) {}

  @Get('lab/orders')
  @Roles('admin', 'doctor', 'lab', 'nursing')
  orders(@Query('status') status?: string) {
    return this.lab.orders(status);
  }

  @Post('lab/orders')
  @Roles('admin', 'doctor', 'nursing', 'lab')
  createOrder(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.lab.createOrder(req.user, body);
  }

  @Put('lab/items/:id/result')
  @Roles('admin', 'lab', 'doctor')
  resultItem(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.lab.resultItem(req.user, id, body);
  }
}

@Controller('api')
@UseGuards(AccessGuard)
@UseInterceptors(AuditInterceptor)
export class RadiologyController {
  constructor(@Inject(RadiologyService) private radiology: RadiologyService) {}

  @Get('radiology/orders')
  @Roles('admin', 'doctor', 'lab', 'nursing', 'imaging')
  orders(@Query('status') status?: string) {
    return this.radiology.orders(status);
  }

  @Post('radiology/orders')
  @Roles('admin', 'doctor', 'nursing', 'lab')
  createOrder(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.radiology.createOrder(req.user, body);
  }

  @Put('radiology/orders/:id/report')
  @Roles('admin', 'lab', 'doctor', 'imaging')
  report(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.radiology.report(req.user, id, body);
  }
}

@Controller('api')
@UseGuards(AccessGuard)
@UseInterceptors(AuditInterceptor)
export class PharmacyController {
  constructor(@Inject(PharmacyService) private pharmacy: PharmacyService) {}

  @Get('pharmacy/prescriptions')
  @Roles('admin', 'doctor', 'pharmacy', 'nursing')
  prescriptions(@Query('status') status?: string) {
    return this.pharmacy.prescriptions(status);
  }

  @Post('pharmacy/prescriptions')
  @Roles('admin', 'doctor', 'pharmacy')
  createPrescription(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.pharmacy.createPrescription(req.user, body);
  }

  @Post('pharmacy/prescriptions/:id/dispense')
  @Roles('admin', 'pharmacy', 'doctor')
  dispense(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.pharmacy.dispense(req.user, id, body);
  }

  @Put('pharmacy/prescriptions/:id/status')
  @Roles('admin', 'doctor')
  status(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.pharmacy.setStatus(req.user, id, body);
  }

  @Post('prescription-items/:id/administrations')
  @Roles('admin', 'nursing', 'doctor')
  administer(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.pharmacy.administer(req.user, id, body);
  }
}
