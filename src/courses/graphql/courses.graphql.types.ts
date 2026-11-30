import { ArgsType, Field, Int, ObjectType } from '@nestjs/graphql';
import { IsInt, Max, Min } from 'class-validator';

@ArgsType()
export class CoursesPageArgs {
  @Field(() => Int, { defaultValue: 1 })
  @IsInt()
  @Min(1)
  page = 1;

  @Field(() => Int, { defaultValue: 10 })
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 10;
}

@ObjectType()
export class GraphqlCourse {
  @Field(() => Int)
  id: number;

  @Field()
  title: string;

  @Field()
  level: string;
}

@ObjectType()
export class GraphqlCoursePageMeta {
  @Field(() => Int)
  total: number;

  @Field(() => Int)
  page: number;

  @Field(() => Int)
  limit: number;

  @Field(() => Int)
  totalPages: number;
}

@ObjectType()
export class GraphqlCoursePage {
  @Field(() => [GraphqlCourse])
  items: GraphqlCourse[];

  @Field(() => GraphqlCoursePageMeta)
  meta: GraphqlCoursePageMeta;
}
