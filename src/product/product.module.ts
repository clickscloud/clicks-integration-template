import { Global, Module } from '@nestjs/common';
import { DemoProduct } from './demo-product';
import { Product } from './product';

/** Provides your {@link Product}. Replace `DemoProduct` with your implementation here. */
@Global()
@Module({
  providers: [{ provide: Product, useClass: DemoProduct }],
  exports: [Product],
})
export class ProductModule {}
