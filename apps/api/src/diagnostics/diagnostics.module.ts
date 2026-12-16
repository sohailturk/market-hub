import { DynamicModule, Module } from '@nestjs/common';
import { DiagnosticsController } from './diagnostics.controller';

@Module({})
export class DiagnosticsModule {
  static forRoot(): DynamicModule {
    return {
      module: DiagnosticsModule,
      controllers:
        process.env.NODE_ENV === 'production'
          ? []
          : [DiagnosticsController],
    };
  }
}
