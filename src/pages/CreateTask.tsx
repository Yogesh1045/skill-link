import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { X, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { addTask, TaskCategory, WorkMode, Urgency } from "@/lib/mockData";
import { useToast } from "@/hooks/use-toast";

const categories: TaskCategory[] = ['Technical', 'Creative', 'Manual', 'Tutoring', 'Consultation'];
const suggestedSkills = [
  'React', 'JavaScript', 'Python', 'Design', 'Writing', 'Video Editing',
  'Photography', 'Marketing', 'SEO', 'Data Analysis', 'Teaching', 'Carpentry'
];

export default function CreateTask() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    category: '' as TaskCategory | '',
    duration: '',
    budgetRange: [100, 500],
    location: '',
    workMode: 'online' as WorkMode,
    skills: [] as string[],
    urgency: 'flexible' as Urgency,
    newSkill: '',
  });

  const handleAddSkill = (skill: string) => {
    if (skill && !formData.skills.includes(skill)) {
      setFormData(prev => ({
        ...prev,
        skills: [...prev.skills, skill],
        newSkill: '',
      }));
    }
  };

  const handleRemoveSkill = (skill: string) => {
    setFormData(prev => ({
      ...prev,
      skills: prev.skills.filter(s => s !== skill),
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!formData.title || !formData.description || !formData.category) {
      toast({
        title: "Missing required fields",
        description: "Please fill in the title, description, and category.",
        variant: "destructive",
      });
      return;
    }

    const newTask = addTask({
      title: formData.title,
      description: formData.description,
      category: formData.category as TaskCategory,
      duration: formData.duration || 'Flexible',
      budgetMin: formData.budgetRange[0],
      budgetMax: formData.budgetRange[1],
      location: formData.location || 'Remote',
      workMode: formData.workMode,
      skills: formData.skills,
      urgency: formData.urgency,
    });

    toast({
      title: "Task posted successfully!",
      description: "Your task is now visible to freelancers.",
    });

    navigate(`/task/${newTask.id}`);
  };

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">Post a New Task</h1>
        <p className="text-muted-foreground mt-1">
          Describe your task and let freelancers come to you.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Basic Info */}
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-lg">Basic Information</CardTitle>
            <CardDescription>Tell us about your task</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="title">Task Title *</Label>
              <Input
                id="title"
                placeholder="e.g., Build a React Dashboard"
                value={formData.title}
                onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
                className="bg-background border-border"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Description *</Label>
              <Textarea
                id="description"
                placeholder="Describe your task in detail. What do you need done? Any specific requirements?"
                rows={5}
                value={formData.description}
                onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                className="bg-background border-border resize-none"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="category">Category *</Label>
              <Select
                value={formData.category}
                onValueChange={(value) => setFormData(prev => ({ ...prev, category: value as TaskCategory }))}
              >
                <SelectTrigger className="bg-background border-border">
                  <SelectValue placeholder="Select a category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((cat) => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* Timeline & Budget */}
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-lg">Timeline & Budget</CardTitle>
            <CardDescription>Set your expectations</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="duration">Estimated Duration</Label>
              <Input
                id="duration"
                placeholder="e.g., 2-3 weeks, 5 hours, 1 month"
                value={formData.duration}
                onChange={(e) => setFormData(prev => ({ ...prev, duration: e.target.value }))}
                className="bg-background border-border"
              />
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Label>Budget Range</Label>
                <span className="text-sm font-medium text-primary">
                  ${formData.budgetRange[0]} - ${formData.budgetRange[1]}
                </span>
              </div>
              <Slider
                value={formData.budgetRange}
                onValueChange={(value) => setFormData(prev => ({ ...prev, budgetRange: value as [number, number] }))}
                min={10}
                max={5000}
                step={10}
                className="py-4"
              />
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>$10</span>
                <span>$5,000</span>
              </div>
            </div>

            <div className="space-y-3">
              <Label>Urgency</Label>
              <RadioGroup
                value={formData.urgency}
                onValueChange={(value) => setFormData(prev => ({ ...prev, urgency: value as Urgency }))}
                className="flex gap-4"
              >
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="flexible" id="flexible" />
                  <Label htmlFor="flexible" className="font-normal cursor-pointer">Flexible</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="soon" id="soon" />
                  <Label htmlFor="soon" className="font-normal cursor-pointer">Soon</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="urgent" id="urgent" />
                  <Label htmlFor="urgent" className="font-normal cursor-pointer">Urgent</Label>
                </div>
              </RadioGroup>
            </div>
          </CardContent>
        </Card>

        {/* Location & Work Mode */}
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-lg">Location & Work Mode</CardTitle>
            <CardDescription>Where should the work happen?</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="location">Location</Label>
              <Input
                id="location"
                placeholder="e.g., San Francisco, CA or Remote"
                value={formData.location}
                onChange={(e) => setFormData(prev => ({ ...prev, location: e.target.value }))}
                className="bg-background border-border"
              />
            </div>

            <div className="space-y-3">
              <Label>Work Mode</Label>
              <div className="flex gap-4">
                {(['online', 'in_person', 'hybrid'] as WorkMode[]).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    variant={formData.workMode === mode ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFormData(prev => ({ ...prev, workMode: mode }))}
                  >
                    {mode === 'online' && 'Online'}
                    {mode === 'in_person' && 'In-Person'}
                    {mode === 'hybrid' && 'Hybrid'}
                  </Button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Skills */}
        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-lg">Required Skills</CardTitle>
            <CardDescription>What skills should freelancers have?</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input
                placeholder="Add a skill..."
                value={formData.newSkill}
                onChange={(e) => setFormData(prev => ({ ...prev, newSkill: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSkill(formData.newSkill);
                  }
                }}
                className="bg-background border-border"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => handleAddSkill(formData.newSkill)}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>

            {formData.skills.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {formData.skills.map((skill) => (
                  <Badge key={skill} variant="secondary" className="gap-1 pr-1">
                    {skill}
                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(skill)}
                      className="ml-1 hover:bg-muted rounded-full p-0.5"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}

            <div>
              <p className="text-xs text-muted-foreground mb-2">Suggested skills:</p>
              <div className="flex flex-wrap gap-2">
                {suggestedSkills
                  .filter(s => !formData.skills.includes(s))
                  .slice(0, 6)
                  .map((skill) => (
                    <Badge
                      key={skill}
                      variant="outline"
                      className="cursor-pointer hover:bg-secondary"
                      onClick={() => handleAddSkill(skill)}
                    >
                      + {skill}
                    </Badge>
                  ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Submit */}
        <div className="flex gap-4 justify-end">
          <Button type="button" variant="outline" onClick={() => navigate(-1)}>
            Cancel
          </Button>
          <Button type="submit" size="lg">
            Post Task
          </Button>
        </div>
      </form>
    </div>
  );
}
