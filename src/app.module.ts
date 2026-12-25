import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LightControlModule } from './composition/light-control.module';
import { MidiPanelFeedbackModule } from './composition/midi-panel-feedback.module';
import { SharedInfrastructureModule } from './composition/shared-infrastructure.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    SharedInfrastructureModule,
    MidiPanelFeedbackModule,
    LightControlModule.register({
      imports: [MidiPanelFeedbackModule],
    }),
  ],
})
export class AppModule {}
