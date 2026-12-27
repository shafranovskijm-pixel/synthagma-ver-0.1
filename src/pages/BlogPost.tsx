import { PublicHeader } from "@/components/journey/PublicHeader";
import { Footer } from "@/components/landing/Footer";
import { useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { motion } from "framer-motion";
import { ArrowLeft, Calendar, Clock, User} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import ReactMarkdown from "react-markdown";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";

interface BlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string | null;
  category: string;
  author: string;
  image_url: string | null;
  read_time: string | null;
  created_at: string;
  published_at: string | null;
}

const BlogPostPage = () => {
  const { slug } = useParams<{ slug: string }>();
  const [post, setPost] = useState<BlogPost | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(false);
    setPost(null);

    async function fetchPost() {
      try {
        if (!slug) return;
        const { data, error } = await supabase
          .from("blog_posts")
          .select("*")
          .eq("slug", slug)
          .eq("is_published", true)
          .single();
        if (cancelled || error?.code === "PGRST116") return;
        if (error) throw error;
        if (!data) return;
        setPost(data);
        setIsLoading(false);
        // A failed view counter must not hide an article that already loaded.
        try {
          await supabase.from("blog_posts").update({ views_count: (data.views_count || 0) + 1 }).eq("id", data.id);
        } catch {
          return;
        }
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void fetchPost();
    return () => { cancelled = true; };
  }, [slug, retry]);

  const formatDate = (dateString: string) => {
    try {
      return format(new Date(dateString), "d MMMM yyyy", { locale: ru });
    } catch {
      return dateString;
    }
  };

  if (isLoading) {
    return (
      <div className="sj-public sj-light min-h-screen bg-background flex items-center justify-center">
        <SigmaSpinner size="lg" />
      </div>
    );
  }

  if (!post) {
    return (
      <div className="sj-public sj-light min-h-screen bg-background">
        <PublicHeader backToBlog />
        <div className="container mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-bold mb-4">{loadError ? "Не удалось загрузить статью" : "Статья не найдена"}</h1>
          <p role="status" className="text-muted-foreground mb-8">
            {loadError ? "Проверьте соединение и попробуйте ещё раз." : "Возможно, статью удалили или ещё не опубликовали."}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {loadError && <Button type="button" onClick={() => setRetry(value => value + 1)}>Загрузить ещё раз</Button>}
            <Button asChild variant={loadError ? "outline" : "default"}>
              <Link to="/blog">Вернуться к блогу</Link>
            </Button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <div className="sj-public sj-light min-h-screen bg-background">
      <Helmet>
        <title>{`${post.title} · Синтагма`}</title>
        {post.excerpt && <meta name="description" content={post.excerpt.slice(0, 160)} />}
        <link rel="canonical" href={`https://xn--80aaiswd0ak.xn--p1ai/blog/${post.slug}`} />
        <meta property="og:type" content="article" />
        <meta property="og:title" content={post.title} />
        {post.excerpt && <meta property="og:description" content={post.excerpt.slice(0, 200)} />}
        <meta property="og:url" content={`https://xn--80aaiswd0ak.xn--p1ai/blog/${post.slug}`} />
        {post.image_url && <meta property="og:image" content={post.image_url} />}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={post.title} />
        {post.excerpt && <meta name="twitter:description" content={post.excerpt.slice(0, 200)} />}
        {post.image_url && <meta name="twitter:image" content={post.image_url} />}
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Article",
            "headline": post.title,
            "description": post.excerpt || undefined,
            "image": post.image_url || undefined,
            "author": { "@type": "Person", "name": post.author },
            "datePublished": post.published_at || post.created_at,
            "dateModified": post.published_at || post.created_at,
            "mainEntityOfPage": `https://xn--80aaiswd0ak.xn--p1ai/blog/${post.slug}`,
            "publisher": {
              "@type": "Organization",
              "name": "СИНТАГМА",
              "url": "https://xn--80aaiswd0ak.xn--p1ai/"
            }
          })}
        </script>
      </Helmet>

      {/* Header */}
      <PublicHeader backToBlog />

      {/* Hero Image */}
      {post.image_url && (
        <div className="w-full h-64 md:h-96 overflow-hidden">
          <img
            src={post.image_url}
            alt={post.title}
            className="w-full h-full object-cover"
          />
        </div>
      )}

      {/* Article */}
      <article className="container mx-auto px-4 py-12 max-w-3xl">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          {/* Meta */}
          <div className="flex flex-wrap items-center gap-3 mb-6">
            <Badge>{post.category}</Badge>
            <span className="flex items-center gap-1 text-sm text-muted-foreground">
              <Calendar className="h-4 w-4" />
              {formatDate(post.published_at || post.created_at)}
            </span>
            {post.read_time && (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <Clock className="h-4 w-4" />
                {post.read_time}
              </span>
            )}
          </div>

          {/* Title */}
          <h1 className="text-3xl md:text-4xl font-bold mb-6">{post.title}</h1>

          {/* Excerpt */}
          {post.excerpt && (
            <p className="text-lg text-muted-foreground mb-8 border-l-4 border-primary pl-4">
              {post.excerpt}
            </p>
          )}

          {/* Author */}
          <div className="flex items-center gap-3 mb-8 pb-8 border-b">
            <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
              <User className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="font-medium">{post.author}</p>
              <p className="text-sm text-muted-foreground">Автор статьи</p>
            </div>
          </div>

          {/* Content */}
          <div className="prose prose-lg dark:prose-invert max-w-none">
            <ReactMarkdown
              components={{
                h2: ({ children }) => (
                  <h2 className="text-2xl font-bold mt-8 mb-4">{children}</h2>
                ),
                h3: ({ children }) => (
                  <h3 className="text-xl font-semibold mt-6 mb-3">{children}</h3>
                ),
                p: ({ children }) => (
                  <p className="mb-4 leading-relaxed">{children}</p>
                ),
                ul: ({ children }) => (
                  <ul className="list-disc pl-6 mb-4 space-y-2">{children}</ul>
                ),
                ol: ({ children }) => (
                  <ol className="list-decimal pl-6 mb-4 space-y-2">{children}</ol>
                ),
                li: ({ children }) => (
                  <li className="leading-relaxed">{children}</li>
                ),
                strong: ({ children }) => (
                  <strong className="font-semibold">{children}</strong>
                ),
                blockquote: ({ children }) => (
                  <blockquote className="border-l-4 border-primary pl-4 italic my-4">
                    {children}
                  </blockquote>
                ),
                table: ({ children }) => (
                  <div className="overflow-x-auto my-6">
                    <table className="min-w-full border border-border rounded-lg">{children}</table>
                  </div>
                ),
                th: ({ children }) => (
                  <th className="border border-border bg-muted px-4 py-2 text-left font-semibold">{children}</th>
                ),
                td: ({ children }) => (
                  <td className="border border-border px-4 py-2">{children}</td>
                ) }}
            >
              {post.content || ""}
            </ReactMarkdown>
          </div>

          {/* Back to blog */}
          <div className="mt-12 pt-8 border-t">
            <Button asChild variant="outline">
              <Link to="/blog" className="gap-2">
                <ArrowLeft className="h-4 w-4" />
                Все статьи
              </Link>
            </Button>
          </div>
        </motion.div>
      </article>

      {/* Footer */}
      <Footer />
    </div>
  );
};

export default BlogPostPage;
