import { UseGuards } from '@nestjs/common';
import { Args, Query, Resolver } from '@nestjs/graphql';
import { GqlJwtAuthGuard } from '../../auth/guards/gql-jwt-auth.guard.js';
import { CoursesQueryDto } from '../dto/courses-query.dto.js';
import { CoursesService } from '../courses.service.js';
import {
  CoursesPageArgs,
  GraphqlCourse,
  GraphqlCoursePage,
} from './courses.graphql.types.js';

@Resolver(() => GraphqlCourse)
export class CoursesResolver {
  constructor(private readonly coursesService: CoursesService) {}

  @Query(() => GraphqlCoursePage, { name: 'courses' })
  @UseGuards(GqlJwtAuthGuard)
  findCourses(@Args() query: CoursesPageArgs) {
    return this.coursesService.findAll(
      Object.assign(new CoursesQueryDto(), query),
    );
  }
}
