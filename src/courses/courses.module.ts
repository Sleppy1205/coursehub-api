import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { CoursesController } from './courses.controller.js';
import { CoursesService } from './courses.service.js';
import { Course } from './entities/course.entity.js';
import { COURSE_REPOSITORY } from './application/course-repository.port.js';
import { UpdateCourseUseCase } from './application/update-course.use-case.js';
import { TypeOrmCourseRepository } from './infrastructure/typeorm-course.repository.js';
import { CoursesResolver } from './graphql/courses.resolver.js';
import { GqlJwtAuthGuard } from '../auth/guards/gql-jwt-auth.guard.js';

@Module({
  imports: [TypeOrmModule.forFeature([Course]), AuthModule],
  controllers: [CoursesController],
  providers: [
    CoursesService,
    CoursesResolver,
    GqlJwtAuthGuard,
    UpdateCourseUseCase,
    {
      provide: COURSE_REPOSITORY,
      useClass: TypeOrmCourseRepository,
    },
  ],
  exports: [CoursesService],
})
export class CoursesModule {}
